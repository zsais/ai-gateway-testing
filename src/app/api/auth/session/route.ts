import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  assertSameOriginCsrf,
  checkRateLimit,
  createDemoSessionToken,
  getClientIp,
  getDemoAccessCode,
  getSessionCookieName,
  isVercelRuntime,
  timingSafeMatch,
} from '@/lib/security';

const LoginSchema = z.object({
  code: z.string().min(1, 'Access code is required').max(256),
});

export async function POST(request: Request) {
  const csrf = assertSameOriginCsrf(request);
  if (!csrf.ok) {
    return NextResponse.json({ error: csrf.reason }, { status: 403 });
  }

  const clientIp = getClientIp(request);
  const rate = checkRateLimit(`login:${clientIp}`, 10, 60_000);
  if (!rate.allowed) {
    return NextResponse.json(
      { error: 'Too many login attempts. Please wait a minute and try again.' },
      {
        status: 429,
        headers: { 'Retry-After': String(rate.retryAfterSec) },
      }
    );
  }

  const expectedCode = getDemoAccessCode();
  if (!expectedCode) {
    return NextResponse.json(
      { error: 'DEMO_ACCESS_CODE is not configured on this server.' },
      { status: 503 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: 'Invalid JSON request body' },
      { status: 400 }
    );
  }

  const parsed = LoginSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Access code is required' },
      { status: 400 }
    );
  }

  const matched = await timingSafeMatch(parsed.data.code.trim(), expectedCode);
  if (!matched) {
    return NextResponse.json(
      { error: 'Invalid demo access code' },
      { status: 401 }
    );
  }

  const { token, maxAge } = await createDemoSessionToken();
  const cookieName = getSessionCookieName(request.url);
  const isSecure = isVercelRuntime() || request.url.startsWith('https://');

  const response = NextResponse.json(
    { authenticated: true },
    { headers: { 'Cache-Control': 'no-store' } }
  );

  response.cookies.set(cookieName, token, {
    httpOnly: true,
    secure: isSecure,
    sameSite: 'strict',
    path: '/',
    maxAge,
  });

  return response;
}

export async function DELETE(request: Request) {
  const csrf = assertSameOriginCsrf(request);
  if (!csrf.ok) {
    return NextResponse.json({ error: csrf.reason }, { status: 403 });
  }

  const cookieName = getSessionCookieName(request.url);
  const isSecure = isVercelRuntime() || request.url.startsWith('https://');
  const response = NextResponse.json(
    { authenticated: false },
    { headers: { 'Cache-Control': 'no-store' } }
  );
  response.cookies.set(cookieName, '', {
    httpOnly: true,
    secure: isSecure,
    sameSite: 'strict',
    path: '/',
    maxAge: 0,
  });
  return response;
}
