import { revalidatePath, revalidateTag } from 'next/cache';
import { NextResponse } from 'next/server';
import { simulateErpCatalogMutation } from '@/lib/gcp-client';
import {
  assertSameOriginCsrf,
  isProductionDeployment,
  timingSafeMatch,
  verifyRequestDemoSession,
} from '@/lib/security';

// ARCH DECISION: Secured webhook & authenticated workbench revalidation endpoint.
// Authorizes either:
// 1. Machine-to-machine webhooks supplying x-revalidate-secret (constant-time match), or
// 2. Authenticated demo visitors clicking the workbench revalidation control (same-origin).
export async function POST(request: Request) {
  const configuredSecret =
    process.env.REVALIDATE_SECRET?.trim() ||
    (isProductionDeployment() ? null : 'cg-revalidate-secret');
  const providedSecret = request.headers.get('x-revalidate-secret');

  const isAuthorizedWebhook = await timingSafeMatch(
    providedSecret,
    configuredSecret
  );

  if (!isAuthorizedWebhook) {
    const session = await verifyRequestDemoSession(request);
    if (!session.authorized) {
      return NextResponse.json(
        { error: 'Unauthorized: valid demo session or x-revalidate-secret required' },
        { status: session.status, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    const csrf = assertSameOriginCsrf(request);
    if (!csrf.ok) {
      return NextResponse.json({ error: csrf.reason }, { status: 403 });
    }
  }

  let body: { simulateErpMutation?: boolean } = {};
  try {
    body = (await request.json()) as {
      simulateErpMutation?: boolean;
    };
  } catch {
    // Allow empty POST body when invoked as a webhook with header secret
  }

  let erpUpdate: {
    updated: boolean;
    catalogVersion: number;
    updatedAt: string;
    adjustedSku: string;
    newUnitPrice: number;
  } | null = null;

  if (body.simulateErpMutation) {
    try {
      erpUpdate = await simulateErpCatalogMutation();
    } catch (err) {
      // Proceed with cache tag revalidation even if optional ERP mutation fails
      console.warn('[api/revalidate] ERP mutation skipped:', err);
    }
  }

  // ARCH DECISION: Trigger Next.js 16 Cache Components tag invalidation plus
  // route shell revalidation so the cached CatalogPanel refreshes immediately.
  revalidateTag('erp-catalog', 'max');
  revalidatePath('/');

  return NextResponse.json(
    {
      revalidated: true,
      tag: 'erp-catalog',
      timestamp: new Date().toISOString(),
      erpUpdate,
    },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}
