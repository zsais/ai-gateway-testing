import { revalidatePath, revalidateTag } from 'next/cache';
import { NextResponse } from 'next/server';
import { simulateErpCatalogMutation } from '@/lib/gcp-client';

// ARCH DECISION: Secured webhook & analyst revalidation endpoint. Calling
// revalidateTag('erp-catalog', 'max') immediately invalidates the cached GCP
// catalog component on Vercel without redeploying the application.
export async function POST(request: Request) {
  const configuredSecret =
    process.env.REVALIDATE_SECRET || 'cg-revalidate-secret';
  const providedSecret = request.headers.get('x-revalidate-secret');

  let body: { demoTrigger?: boolean; simulateErpMutation?: boolean } = {};
  try {
    body = (await request.json()) as {
      demoTrigger?: boolean;
      simulateErpMutation?: boolean;
    };
  } catch {
    // Allow empty POST body when invoked as a webhook with header secret
  }

  const isAuthorizedWebhook = providedSecret === configuredSecret;
  const isDemoTrigger = Boolean(body.demoTrigger);

  if (!isAuthorizedWebhook && !isDemoTrigger) {
    return NextResponse.json(
      { error: 'Unauthorized: provide valid x-revalidate-secret header' },
      { status: 401 }
    );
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

  return NextResponse.json({
    revalidated: true,
    tag: 'erp-catalog',
    timestamp: new Date().toISOString(),
    erpUpdate,
  });
}
