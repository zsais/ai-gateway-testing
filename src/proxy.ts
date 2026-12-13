import { NextResponse, type NextRequest } from 'next/server';
import { verifyRequestDemoSession } from '@/lib/security';

/**
 * Next.js 16 Proxy — single lightweight DEMO_ACCESS_CODE gate protecting the
 * UI and API routes from random internet traffic and crawlers.
 *
 * ARCH DECISION:
 * 1. Exclude `/.well-known/workflow/*` in `config.matcher` so Vercel Workflow
 *    queue deliveries to `/.well-known/workflow/v1/flow` are never blocked or
 *    intercepted.
 * 2. Allow machine-to-machine `POST /api/revalidate` requests carrying
 *    `x-revalidate-secret` through to the route handler's constant-time verifier.
 */
export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // Always allow login page and auth session endpoint
  if (pathname === '/login' || pathname === '/api/auth/session') {
    return NextResponse.next();
  }

  // Allow webhook-style cache revalidation requests to be verified inside the route handler
  if (
    pathname === '/api/revalidate' &&
    request.method === 'POST' &&
    Boolean(request.headers.get('x-revalidate-secret'))
  ) {
    return NextResponse.next();
  }

  const session = await verifyRequestDemoSession(request);
  if (session.authorized) {
    return NextResponse.next();
  }

  // Return JSON 401/503 for API calls; redirect browser page requests to /login
  if (pathname.startsWith('/api/')) {
    return NextResponse.json(
      { error: session.reason },
      {
        status: session.status,
        headers: {
          'Cache-Control': 'no-store',
        },
      }
    );
  }

  const loginUrl = new URL('/login', request.url);
  if (pathname !== '/') {
    loginUrl.searchParams.set('next', pathname);
  }
  return NextResponse.redirect(loginUrl);
}

export const config = {
  matcher: [
    /*
     * Match all request paths except:
     * - .well-known/workflow/* (Vercel Workflow runtime queue & hook routes)
     * - _next/static (static assets)
     * - _next/image (image optimization)
     * - favicon.ico and robots.txt
     */
    '/((?!\\.well-known/workflow|_next/static|_next/image|favicon\\.ico|robots\\.txt).*)',
  ],
};
