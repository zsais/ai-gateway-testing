/**
 * Shared security utilities for ContractGuard (Web Crypto compatible across
 * Next.js 16 Proxy and Node.js Route Handlers).
 */

const SESSION_CONTEXT = 'contractguard-demo-session-v1';
const SESSION_TTL_SECONDS = 60 * 60 * 24; // 24 hours

export const PROD_SESSION_COOKIE = '__Host-cg_demo';
export const LOCAL_SESSION_COOKIE = 'cg_demo';

export function isProductionDeployment(): boolean {
  return process.env.NODE_ENV === 'production' || process.env.VERCEL === '1';
}

export function isVercelRuntime(): boolean {
  return process.env.VERCEL === '1';
}

export function isVercelPreviewDeployment(): boolean {
  return process.env.VERCEL_ENV === 'preview';
}

export function isMockErpAllowed(): boolean {
  return !isProductionDeployment() || isVercelPreviewDeployment();
}

export function getDemoAccessCode(): string | null {
  const code = process.env.DEMO_ACCESS_CODE?.trim();
  return code && code.length > 0 ? code : null;
}

export function getSessionCookieName(requestUrl?: string): string {
  if (isVercelRuntime()) {
    return PROD_SESSION_COOKIE;
  }
  if (requestUrl?.startsWith('https://')) {
    return PROD_SESSION_COOKIE;
  }
  return LOCAL_SESSION_COOKIE;
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function hexToBytes(hex: string): Uint8Array | null {
  if (hex.length % 2 !== 0 || !/^[0-9a-f]+$/i.test(hex)) {
    return null;
  }
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function constantTimeBytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

/**
 * Constant-time string comparison using SHA-256 digests so secret length
 * differences do not leak timing information.
 */
export async function timingSafeMatch(
  provided: string | null | undefined,
  expected: string | null | undefined
): Promise<boolean> {
  if (!provided || !expected) return false;
  const encoder = new TextEncoder();
  const [hashA, hashB] = await Promise.all([
    crypto.subtle.digest('SHA-256', encoder.encode(provided)),
    crypto.subtle.digest('SHA-256', encoder.encode(expected)),
  ]);
  return constantTimeBytesEqual(new Uint8Array(hashA), new Uint8Array(hashB));
}

async function importHmacKey(secret: string): Promise<CryptoKey> {
  const encoder = new TextEncoder();
  // Derive a domain-separated key directly from DEMO_ACCESS_CODE so only one
  // secret needs to be configured for the demo gate.
  const keyMaterial = await crypto.subtle.digest(
    'SHA-256',
    encoder.encode(`${SESSION_CONTEXT}:${secret}`)
  );
  return crypto.subtle.importKey(
    'raw',
    keyMaterial,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify']
  );
}

export async function createDemoSessionToken(): Promise<{
  token: string;
  maxAge: number;
}> {
  const accessCode = getDemoAccessCode();
  if (!accessCode) {
    throw new Error('DEMO_ACCESS_CODE is not configured.');
  }

  const exp = Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS;
  const payload = `v1.${exp}`;
  const key = await importHmacKey(accessCode);
  const sigBuf = await crypto.subtle.sign(
    'HMAC',
    key,
    new TextEncoder().encode(payload)
  );
  const sigHex = bytesToHex(new Uint8Array(sigBuf));

  return {
    token: `${payload}.${sigHex}`,
    maxAge: SESSION_TTL_SECONDS,
  };
}

export async function verifyDemoSessionToken(
  token: string | null | undefined
): Promise<boolean> {
  const accessCode = getDemoAccessCode();
  if (!accessCode || !token) return false;

  const parts = token.split('.');
  if (parts.length !== 3 || parts[0] !== 'v1') return false;

  const exp = Number(parts[1]);
  if (!Number.isFinite(exp) || exp <= Math.floor(Date.now() / 1000)) {
    return false;
  }

  const providedSig = hexToBytes(parts[2]);
  if (!providedSig) return false;

  const key = await importHmacKey(accessCode);
  const expectedSigBuf = await crypto.subtle.sign(
    'HMAC',
    key,
    new TextEncoder().encode(`${parts[0]}.${parts[1]}`)
  );

  return constantTimeBytesEqual(providedSig, new Uint8Array(expectedSigBuf));
}

function parseCookieHeader(
  cookieHeader: string | null
): Record<string, string> {
  const cookies: Record<string, string> = {};
  if (!cookieHeader) return cookies;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        cookies[key] = decodeURIComponent(val);
      } catch {
        // Ignore malformed percent-encoding instead of throwing a 500 URIError
        cookies[key] = val;
      }
    }
  }
  return cookies;
}

export type SessionCheckResult =
  | { authorized: true; mode: 'cookie' | 'local-dev-bypass' }
  | { authorized: false; status: 401 | 503; reason: string };

/**
 * Verifies the demo session cookie on a Request.
 * - Production: fails closed if DEMO_ACCESS_CODE is missing (503) or cookie is invalid (401).
 * - Local dev (NODE_ENV=development & not on Vercel): allows zero-friction access when DEMO_ACCESS_CODE is unset.
 */
export async function verifyRequestDemoSession(
  request: Request
): Promise<SessionCheckResult> {
  const accessCode = getDemoAccessCode();

  if (!accessCode) {
    if (isProductionDeployment()) {
      return {
        authorized: false,
        status: 503,
        reason: 'DEMO_ACCESS_CODE is not configured in production.',
      };
    }
    return { authorized: true, mode: 'local-dev-bypass' };
  }

  const cookies = parseCookieHeader(request.headers.get('cookie'));
  const token = isVercelRuntime()
    ? cookies[PROD_SESSION_COOKIE]
    : cookies[PROD_SESSION_COOKIE] || cookies[LOCAL_SESSION_COOKIE];

  const valid = await verifyDemoSessionToken(token);
  if (!valid) {
    return {
      authorized: false,
      status: 401,
      reason: 'Authentication required. Enter the demo access code at /login.',
    };
  }

  return { authorized: true, mode: 'cookie' };
}

/**
 * Validates same-origin CSRF headers on state-mutating browser requests.
 */
export function assertSameOriginCsrf(request: Request): {
  ok: boolean;
  reason?: string;
} {
  const secFetchSite = request.headers.get('sec-fetch-site');
  if (secFetchSite && secFetchSite === 'cross-site') {
    return { ok: false, reason: 'Cross-site request blocked (Sec-Fetch-Site).' };
  }

  const origin = request.headers.get('origin');
  if (!origin) {
    // Non-browser / server-to-server requests omit Origin
    return { ok: true };
  }

  const expectedHost =
    request.headers.get('x-forwarded-host') || request.headers.get('host');
  if (!expectedHost) {
    return { ok: false, reason: 'Missing Host header for Origin validation.' };
  }

  try {
    const originHost = new URL(origin).host.toLowerCase();
    const targetHost = expectedHost.split(',')[0].trim().toLowerCase();
    if (originHost !== targetHost) {
      return {
        ok: false,
        reason: `Cross-origin request rejected (${originHost} != ${targetHost}).`,
      };
    }
    return { ok: true };
  } catch {
    return { ok: false, reason: 'Malformed Origin header.' };
  }
}

// Simple per-instance sliding-window rate limiter for brute-force protection
const rateLimitBuckets = new Map<string, number[]>();

export function checkRateLimit(
  key: string,
  maxRequests: number,
  windowMs: number
): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  const windowStart = now - windowMs;
  const timestamps = (rateLimitBuckets.get(key) ?? []).filter(
    (ts) => ts > windowStart
  );

  if (timestamps.length >= maxRequests) {
    const oldest = timestamps[0];
    const retryAfterSec = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
    rateLimitBuckets.set(key, timestamps);
    return { allowed: false, retryAfterSec };
  }

  timestamps.push(now);
  rateLimitBuckets.set(key, timestamps);

  // Prevent unbounded bucket growth
  if (rateLimitBuckets.size > 1000) {
    const firstKey = rateLimitBuckets.keys().next().value;
    if (firstKey) rateLimitBuckets.delete(firstKey);
  }

  return { allowed: true, retryAfterSec: 0 };
}

export function getClientIp(request: Request): string {
  const realIp = request.headers.get('x-real-ip')?.trim();
  if (realIp) {
    return realIp;
  }
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) {
    return forwarded.split(',')[0].trim();
  }
  return 'unknown';
}
