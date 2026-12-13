import { serve } from '@hono/node-server';
import { OAuth2Client } from 'google-auth-library';
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import crypto from 'node:crypto';
import { z } from 'zod';

/**
 * ContractGuard GCP ERP System of Record (Hardened Cloud Run Service)
 *
 * ARCH DECISION: Keep master pricing catalog, compliance audit ledger, and
 * cross-instance workflow run metadata behind a private Cloud Run IAM boundary
 * with in-container Google OIDC ID token verification (defense in depth).
 */

export interface CatalogItem {
  sku: string;
  description: string;
  category: string;
  unitPrice: number;
  uom: string;
  currency: 'USD';
  maxAllowedVariancePct: number;
  lastUpdated: string;
}

export interface AuditRecord {
  auditId: string;
  runId: string;
  contractId: string;
  vendorName: string;
  decision: 'AUTO_APPROVED' | 'APPROVED' | 'REJECTED';
  reviewer: string;
  note: string;
  maxAbsVariancePct: number;
  unknownSkuCount: number;
  totalContractValue: number;
  recordedAt: string;
}

const IS_PROD =
  process.env.NODE_ENV === 'production' || Boolean(process.env.K_SERVICE);
const DEMO_BOUNDARY_KEY =
  process.env.DEMO_BOUNDARY_KEY || (IS_PROD ? '' : 'cg-demo-boundary-secret');
const EXPECTED_AUDIENCES = (process.env.EXPECTED_AUDIENCE || '')
  .split(/[,\s;]+/)
  .map((url) => url.trim().replace(/\/$/, ''))
  .filter(Boolean);
const ALLOWED_INVOKER_SA_EMAIL =
  process.env.ALLOWED_INVOKER_SA_EMAIL?.trim().toLowerCase() || '';
const PORT = Number(process.env.PORT || 8080);

const MAX_AUDIT_RECORDS = 100;
const MAX_RUN_RECORDS = 50;
const MAX_TRANSIENT_TRACKERS = 200;

const oauthClient = new OAuth2Client();

let catalogVersion = 1;
let catalogUpdatedAt = new Date().toISOString();

const masterCatalog: CatalogItem[] = [
  {
    sku: 'MED-GLOVE-NIT-L',
    description: 'Nitrile Exam Gloves — Powder-Free Large (Case/1000)',
    category: 'Medical Consumables',
    unitPrice: 42.0,
    uom: 'CASE',
    currency: 'USD',
    maxAllowedVariancePct: 5,
    lastUpdated: catalogUpdatedAt,
  },
  {
    sku: 'MED-SYR-5ML',
    description: 'Sterile Luer-Lock Syringes 5mL (Box/200)',
    category: 'Medical Consumables',
    unitPrice: 28.5,
    uom: 'BOX',
    currency: 'USD',
    maxAllowedVariancePct: 5,
    lastUpdated: catalogUpdatedAt,
  },
  {
    sku: 'MED-MASK-N95',
    description: 'NIOSH N95 Particulate Respirator (Box/50)',
    category: 'PPE',
    unitPrice: 64.0,
    uom: 'BOX',
    currency: 'USD',
    maxAllowedVariancePct: 5,
    lastUpdated: catalogUpdatedAt,
  },
  {
    sku: 'LOG-FRT-ZONE4',
    description: 'Refrigerated Zone-4 Regional Freight Lane',
    category: 'Cold-Chain Logistics',
    unitPrice: 1250.0,
    uom: 'SHIPMENT',
    currency: 'USD',
    maxAllowedVariancePct: 5,
    lastUpdated: catalogUpdatedAt,
  },
  {
    sku: 'LOG-FUEL-SUR',
    description: 'Temperature-Controlled Diesel Fuel Surcharge',
    category: 'Cold-Chain Logistics',
    unitPrice: 185.0,
    uom: 'SHIPMENT',
    currency: 'USD',
    maxAllowedVariancePct: 5,
    lastUpdated: catalogUpdatedAt,
  },
  {
    sku: 'LOG-PALLET-STD',
    description: 'Heat-Treated ISPM-15 Pharma Pallet Handling',
    category: 'Warehouse Handling',
    unitPrice: 34.0,
    uom: 'PALLET',
    currency: 'USD',
    maxAllowedVariancePct: 5,
    lastUpdated: catalogUpdatedAt,
  },
  {
    sku: 'PHA-COLD-2C8C',
    description: 'Validated 2C-8C Biologics Thermal Shipper',
    category: 'Biologics Cold Chain',
    unitPrice: 420.0,
    uom: 'UNIT',
    currency: 'USD',
    maxAllowedVariancePct: 5,
    lastUpdated: catalogUpdatedAt,
  },
  {
    sku: 'PHA-LOGGER-BLE',
    description: 'NIST-Calibrated BLE Temperature Telemetry Logger',
    category: 'Biologics Cold Chain',
    unitPrice: 75.0,
    uom: 'UNIT',
    currency: 'USD',
    maxAllowedVariancePct: 5,
    lastUpdated: catalogUpdatedAt,
  },
];

// Bounded in-memory stores
const transientAttemptCounter = new Map<string, number>();
const auditLedger: AuditRecord[] = [];
const runRecords = new Map<string, Record<string, unknown>>();

function constantTimeMatch(a: string | undefined, b: string): boolean {
  if (!a || !b) return false;
  const hashA = crypto.createHash('sha256').update(a).digest();
  const hashB = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

async function verifyGoogleOidcToken(
  token: string,
  hostHeader: string | undefined
): Promise<{ valid: boolean; reason?: string }> {
  const audience: string | string[] =
    EXPECTED_AUDIENCES.length > 0
      ? EXPECTED_AUDIENCES
      : hostHeader
        ? `https://${hostHeader}`
        : '';
  if (!audience || (Array.isArray(audience) && audience.length === 0)) {
    return { valid: false, reason: 'Unable to determine expected OIDC audience' };
  }

  try {
    const ticket = await oauthClient.verifyIdToken({
      idToken: token,
      audience,
    });
    const payload = ticket.getPayload();
    if (!payload) {
      return { valid: false, reason: 'Empty OIDC token payload' };
    }
    if (ALLOWED_INVOKER_SA_EMAIL) {
      const email = payload.email?.toLowerCase();
      if (!payload.email_verified || email !== ALLOWED_INVOKER_SA_EMAIL) {
        return {
          valid: false,
          reason: 'Token principal does not match ALLOWED_INVOKER_SA_EMAIL',
        };
      }
    }
    return { valid: true };
  } catch (err) {
    return {
      valid: false,
      reason: err instanceof Error ? err.message : 'OIDC token verification failed',
    };
  }
}

const CatalogMatchSchema = z.object({
  runId: z.string().min(1).max(120).optional().default('anonymous-run'),
  skus: z.array(z.string().min(1).max(80)).max(100).default([]),
  simulateTransient503: z.boolean().optional().default(false),
});

const AuditPayloadSchema = z.object({
  runId: z.string().min(1).max(120),
  contractId: z.string().min(1).max(120),
  vendorName: z.string().min(1).max(200),
  decision: z.enum(['AUTO_APPROVED', 'APPROVED', 'REJECTED']),
  reviewer: z.string().min(1).max(120),
  note: z.string().min(1).max(1500),
  maxAbsVariancePct: z.number().finite(),
  unknownSkuCount: z.number().int().min(0),
  totalContractValue: z.number().finite().min(0),
});

const RunRecordSchema = z
  .object({
    runId: z.string().regex(/^run_[a-z0-9]+_[a-f0-9]{8}$/),
    createdAt: z.string(),
    updatedAt: z.string(),
  })
  .passthrough();

const app = new Hono();

// Reject oversized request bodies across all routes
app.use(
  '*',
  bodyLimit({
    maxSize: 64 * 1024,
    onError: (c) => c.json({ error: 'Payload too large (max 64KB)' }, 413),
  })
);

// ARCH DECISION: Server-to-server boundary — no browser CORS in production,
// and enforce authentication on every route except minimal GET /health.
app.use('*', async (c, next) => {
  if (c.req.path === '/health' && c.req.method === 'GET') {
    await next();
    return;
  }

  if (IS_PROD) {
    const authHeader = c.req.header('authorization');
    if (!authHeader?.startsWith('Bearer ')) {
      return c.json(
        { error: 'Unauthorized: Bearer Google OIDC ID token required' },
        401
      );
    }
    const token = authHeader.slice('Bearer '.length).trim();
    const verification = await verifyGoogleOidcToken(
      token,
      c.req.header('host')
    );
    if (!verification.valid) {
      console.warn(
        `[gcp-erp-service] Rejected OIDC token: ${verification.reason}`
      );
      return c.json({ error: 'Unauthorized: invalid OIDC token' }, 401);
    }
    await next();
    return;
  }

  // Local dev mode: allow constant-time X-Demo-Boundary-Key
  const demoKey = c.req.header('x-demo-boundary-key');
  if (!constantTimeMatch(demoKey, DEMO_BOUNDARY_KEY)) {
    return c.json(
      {
        error: 'Unauthorized across local GCP ERP boundary',
        hint: 'Provide valid X-Demo-Boundary-Key in local dev mode',
      },
      401
    );
  }
  await next();
});

app.get('/health', (c) => {
  return c.json({ status: 'ok' });
});

app.get('/catalog', (c) => {
  return c.json({
    service: 'GCP Cloud Run Master Pricing Catalog',
    catalogVersion,
    updatedAt: catalogUpdatedAt,
    items: masterCatalog,
  });
});

app.post('/catalog/simulate-update', (c) => {
  catalogVersion += 1;
  catalogUpdatedAt = new Date().toISOString();

  // Apply a subtle deterministic price adjustment to the first SKU so the UI
  // shows both catalogVersion and ERP pricing refresh after revalidateTag().
  const delta = catalogVersion % 2 === 0 ? 0.25 : -0.25;
  masterCatalog[0] = {
    ...masterCatalog[0],
    unitPrice: Number((masterCatalog[0].unitPrice + delta).toFixed(2)),
    lastUpdated: catalogUpdatedAt,
  };

  return c.json({
    updated: true,
    catalogVersion,
    updatedAt: catalogUpdatedAt,
    adjustedSku: masterCatalog[0].sku,
    newUnitPrice: masterCatalog[0].unitPrice,
  });
});

app.post('/catalog/match', async (c) => {
  let rawBody: unknown;
  try {
    rawBody = await c.req.json();
  } catch {
    return c.json({ error: 'Invalid JSON body' }, 400);
  }

  const parsed = CatalogMatchSchema.safeParse(rawBody);
  if (!parsed.success) {
    return c.json({ error: 'Invalid match request payload' }, 400);
  }

  const { runId, skus, simulateTransient503 } = parsed.data;
  const attempt = (transientAttemptCounter.get(runId) ?? 0) + 1;
  transientAttemptCounter.set(runId, attempt);
  if (transientAttemptCounter.size > MAX_TRANSIENT_TRACKERS) {
    const oldest = transientAttemptCounter.keys().next().value;
    if (oldest) transientAttemptCounter.delete(oldest);
  }

  // ARCH DECISION: Deterministically fail attempts 1 and 2 with HTTP 503 when
  // chaos mode is enabled so Vercel Workflow SDK's durable step retry recovers
  // automatically on attempt 3 without losing prior LLM extraction state.
  if (simulateTransient503 && attempt < 3) {
    console.warn(
      `[gcp-erp-service] Returning simulated 503 for runId=${runId} (attempt ${attempt}/3)`
    );
    return c.json(
      {
        error:
          'GCP Cloud Spanner read replica temporarily unavailable (simulated 503)',
        code: 'ERP_TRANSIENT_503',
        runId,
        attempt,
        retryAfterSeconds: 1,
      },
      503
    );
  }

  const catalogMap = new Map(
    masterCatalog.map((item) => [item.sku.toUpperCase(), item])
  );

  const matches = skus.map((sku) => {
    const normalized = sku.trim().toUpperCase();
    const record = catalogMap.get(normalized) ?? null;
    return {
      requestedSku: sku,
      found: Boolean(record),
      catalogItem: record,
    };
  });

  return c.json({
    runId,
    catalogVersion,
    attemptsRequired: attempt,
    recoveredFromTransientFailure: simulateTransient503 && attempt >= 3,
    matchedAt: new Date().toISOString(),
    matches,
  });
});

app.post('/audit', async (c) => {
  let rawBody: unknown;
  try {
    rawBody = await c.req.json();
  } catch {
    return c.json({ error: 'Invalid JSON body' }, 400);
  }

  const parsed = AuditPayloadSchema.safeParse(rawBody);
  if (!parsed.success) {
    return c.json({ error: 'Invalid audit payload' }, 400);
  }

  const body = parsed.data;
  const record: AuditRecord = {
    auditId: `GCP-AUD-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
    runId: body.runId,
    contractId: body.contractId,
    vendorName: body.vendorName,
    decision: body.decision,
    reviewer: body.reviewer,
    note: body.note,
    maxAbsVariancePct: body.maxAbsVariancePct,
    unknownSkuCount: body.unknownSkuCount,
    totalContractValue: body.totalContractValue,
    recordedAt: new Date().toISOString(),
  };

  auditLedger.unshift(record);
  if (auditLedger.length > MAX_AUDIT_RECORDS) {
    auditLedger.length = MAX_AUDIT_RECORDS;
  }

  console.log(
    `[gcp-erp-service] Audit committed: ${record.auditId} | contract=${record.contractId} | decision=${record.decision}`
  );

  return c.json(record, 201);
});

app.get('/audit', (c) => {
  return c.json({
    total: auditLedger.length,
    records: auditLedger.slice(0, 50),
  });
});

// =============================================================================
// Bounded Workflow Run Metadata Store (Zero-Extra-Vendor Multi-Instance State)
// =============================================================================

app.get('/runs', (c) => {
  const runs = Array.from(runRecords.values()).sort((a, b) =>
    String(b.createdAt ?? '').localeCompare(String(a.createdAt ?? ''))
  );
  return c.json({ runs: runs.slice(0, 30) });
});

app.get('/runs/:runId', (c) => {
  const runId = c.req.param('runId');
  const record = runRecords.get(runId);
  if (!record) {
    return c.json({ error: 'Run not found' }, 404);
  }
  return c.json(record);
});

app.put('/runs/:runId', async (c) => {
  const runId = c.req.param('runId');
  let rawBody: unknown;
  try {
    rawBody = await c.req.json();
  } catch {
    return c.json({ error: 'Invalid JSON body' }, 400);
  }

  const parsed = RunRecordSchema.safeParse(rawBody);
  if (!parsed.success || parsed.data.runId !== runId) {
    return c.json({ error: 'Invalid workflow run record' }, 400);
  }

  runRecords.delete(runId);
  runRecords.set(runId, parsed.data);
  if (runRecords.size > MAX_RUN_RECORDS) {
    const oldest = runRecords.keys().next().value;
    if (oldest) runRecords.delete(oldest);
  }

  return c.json(parsed.data);
});

console.log(
  `[gcp-erp-service] Starting hardened GCP ERP service on port ${PORT} (prod=${IS_PROD})`
);

serve({
  fetch: app.fetch,
  port: PORT,
});
