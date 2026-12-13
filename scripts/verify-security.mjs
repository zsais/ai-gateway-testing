#!/usr/bin/env node
/**
 * Local security regression smoke suite for ContractGuard.
 * Verifies headers, passcode gate, CSRF origin checks, workflow exclusions,
 * and fail-closed GCP ERP production JWT verification.
 */
import assert from 'node:assert/strict';

const WEB_URL = process.env.WEB_URL || 'http://127.0.0.1:3000';
const ERP_URL = process.env.ERP_URL || 'http://127.0.0.1:8080';
const DEMO_ACCESS_CODE = process.env.DEMO_ACCESS_CODE || 'test-demo-passcode-123';
const REVALIDATE_SECRET = process.env.REVALIDATE_SECRET || 'test-revalidate-secret-0123456789abcdef';

async function main() {
  console.log('==> Running ContractGuard Security Smoke Suite...');

  // 1. Security & noindex headers on /login
  const loginPageRes = await fetch(`${WEB_URL}/login`, { redirect: 'manual' });
  assert.equal(loginPageRes.status, 200, 'GET /login should return 200');
  assert.equal(loginPageRes.headers.get('x-powered-by'), null, 'X-Powered-By must be stripped');
  assert.equal(loginPageRes.headers.get('x-frame-options'), 'DENY', 'X-Frame-Options must be DENY');
  assert.equal(loginPageRes.headers.get('x-content-type-options'), 'nosniff');
  assert.ok(loginPageRes.headers.get('content-security-policy')?.includes("frame-ancestors 'none'"));
  assert.ok(loginPageRes.headers.get('strict-transport-security')?.includes('max-age=63072000'));
  assert.ok(loginPageRes.headers.get('x-robots-tag')?.includes('noindex'));
  console.log('  [PASS] Security headers + X-Robots-Tag verified');

  // 2. robots.txt blocks crawlers
  const robotsRes = await fetch(`${WEB_URL}/robots.txt`);
  assert.equal(robotsRes.status, 200);
  const robotsBody = await robotsRes.text();
  assert.ok(robotsBody.includes('Disallow: /'), 'robots.txt must disallow /');
  console.log('  [PASS] robots.txt Disallow: / verified');

  // 3. Unauthenticated UI redirects to /login
  const homeRes = await fetch(`${WEB_URL}/`, { redirect: 'manual' });
  assert.equal(homeRes.status, 307, 'Unauthenticated GET / must redirect');
  assert.ok(homeRes.headers.get('location')?.includes('/login'));
  console.log('  [PASS] Unauthenticated GET / redirects to /login');

  // 4. Unauthenticated API routes return 401
  for (const [method, path, body] of [
    ['GET', '/api/contracts', undefined],
    ['POST', '/api/contracts', JSON.stringify({ rawContractText: 'A'.repeat(40) })],
    ['POST', '/api/reviews/run_abc123_01234567/decision', JSON.stringify({ decision: 'APPROVE', reviewer: 'Eve', note: 'Spoof' })],
    ['POST', '/api/revalidate', JSON.stringify({ demoTrigger: true, simulateErpMutation: true })],
  ]) {
    const res = await fetch(`${WEB_URL}${path}`, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body,
    });
    assert.equal(res.status, 401, `${method} ${path} must reject unauthenticated callers with 401 (got ${res.status})`);
  }
  console.log('  [PASS] All unauthenticated API routes return 401 (demoTrigger bypass closed)');

  // 5. Workflow internal route excluded from login redirect
  const wfRes = await fetch(`${WEB_URL}/.well-known/workflow/v1/manifest.json`, {
    redirect: 'manual',
  });
  assert.notEqual(wfRes.status, 307, 'Workflow well-known routes must not be redirected to /login');
  console.log(`  [PASS] /.well-known/workflow/v1/manifest.json not redirected (status=${wfRes.status})`);

  // 6. Wrong passcode rejected; valid passcode issues HttpOnly SameSite=Strict cookie
  const badLogin = await fetch(`${WEB_URL}/api/auth/session`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code: 'wrong-code' }),
  });
  assert.equal(badLogin.status, 401);

  const goodLogin = await fetch(`${WEB_URL}/api/auth/session`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code: DEMO_ACCESS_CODE }),
  });
  assert.equal(goodLogin.status, 200);
  const setCookie = goodLogin.headers.get('set-cookie') || '';
  assert.ok(/httponly/i.test(setCookie), 'Session cookie must be HttpOnly');
  assert.ok(/samesite=strict/i.test(setCookie), 'Session cookie must be SameSite=Strict');
  const cookiePair = setCookie.split(';')[0];
  console.log('  [PASS] Passcode login issues HttpOnly SameSite=Strict session cookie');

  // 7. Cross-origin CSRF blocked even with valid session cookie
  const csrfRes = await fetch(`${WEB_URL}/api/contracts`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Cookie: cookiePair,
      Origin: 'https://evil.example',
    },
    body: JSON.stringify({ rawContractText: 'A'.repeat(40) }),
  });
  assert.equal(csrfRes.status, 403, 'Cross-origin POST must return 403');
  console.log('  [PASS] Cross-origin CSRF POST blocked with 403');

  // 8. Authenticated GET /api/contracts succeeds and redacts prod telemetry
  const authedContracts = await fetch(`${WEB_URL}/api/contracts`, {
    headers: { Cookie: cookiePair },
  });
  assert.equal(authedContracts.status, 200);
  const contractsJson = await authedContracts.json();
  assert.equal(contractsJson.authTelemetry.serviceAccountEmail, undefined, 'serviceAccountEmail must be redacted in prod');
  console.log('  [PASS] Authenticated GET /api/contracts succeeds with redacted telemetry');

  // 9. Revalidate webhook with valid x-revalidate-secret succeeds without cookie
  const revalRes = await fetch(`${WEB_URL}/api/revalidate`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-revalidate-secret': REVALIDATE_SECRET,
    },
    body: JSON.stringify({ simulateErpMutation: false }),
  });
  assert.equal(revalRes.status, 200);
  console.log('  [PASS] Authorized webhook POST /api/revalidate succeeds');

  // 10. GCP ERP Service production auth checks (if ERP_URL is reachable)
  try {
    const healthRes = await fetch(`${ERP_URL}/health`);
    assert.equal(healthRes.status, 200);
    const healthJson = await healthRes.json();
    assert.deepEqual(healthJson, { status: 'ok' }, 'GET /health must be minimal');

    const demoKeyRes = await fetch(`${ERP_URL}/catalog`, {
      headers: { 'X-Demo-Boundary-Key': 'cg-demo-boundary-secret' },
    });
    assert.equal(demoKeyRes.status, 401, 'Prod GCP ERP must reject X-Demo-Boundary-Key');

    const forgedBearerRes = await fetch(`${ERP_URL}/catalog`, {
      headers: { Authorization: 'Bearer forged-not-a-google-jwt' },
    });
    assert.equal(forgedBearerRes.status, 401, 'Prod GCP ERP must reject forged Bearer tokens');
    console.log('  [PASS] Hardened GCP ERP rejects X-Demo-Boundary-Key and forged Bearer tokens');
  } catch (err) {
    console.error('  [FAIL] GCP ERP check failed:', err);
    process.exit(1);
  }

  console.log('\nALL SECURITY SMOKE CHECKS PASSED!');
}

main().catch((err) => {
  console.error('Security smoke test failed:', err);
  process.exit(1);
});
