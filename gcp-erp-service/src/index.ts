import { serve } from '@hono/node-server';
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import crypto from 'node:crypto';

/**
 * ContractGuard GCP ERP System of Record Stub (Cloud Run Ready)
 *
 * ARCH DECISION: Keep master pricing catalog + compliance audit ledger in a
 * separate deployable service behind a real HTTP network boundary so the demo
 * proves Vercel augments an existing GCP estate rather than replacing it.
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

const DEMO_BOUNDARY_KEY =
  process.env.DEMO_BOUNDARY_KEY || 'cg-demo-boundary-secret';
const PORT = Number(process.env.PORT || 8080);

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

// Tracks transient 503 retry simulation counts per runId
const transientAttemptCounter = new Map<string, number>();

// In-memory immutable compliance audit ledger
const auditLedger: AuditRecord[] = [];

const app = new Hono();

app.use('*', cors());

// ARCH DECISION: Enforce boundary authentication on all ERP routes except /health.
// In production on Cloud Run, Google IAM validates the OIDC ID Token in the
// Authorization: Bearer header before traffic reaches the container; in local dev,
// X-Demo-Boundary-Key provides zero-friction shared-secret verification.
app.use('/catalog/*', async (c, next) => {
  const authHeader = c.req.header('authorization');
  const demoKey = c.req.header('x-demo-boundary-key');

  const hasBearer = Boolean(authHeader?.startsWith('Bearer '));
  const hasValidDemoKey = demoKey === DEMO_BOUNDARY_KEY;

  if (!hasBearer && !hasValidDemoKey) {
    return c.json(
      {
        error: 'Unauthorized across GCP ERP boundary',
        hint: 'Provide Authorization: Bearer <GCP OIDC ID Token> or X-Demo-Boundary-Key',
      },
      401
    );
  }
  await next();
});

app.use('/catalog', async (c, next) => {
  const authHeader = c.req.header('authorization');
  const demoKey = c.req.header('x-demo-boundary-key');
  const hasBearer = Boolean(authHeader?.startsWith('Bearer '));
  const hasValidDemoKey = demoKey === DEMO_BOUNDARY_KEY;

  if (!hasBearer && !hasValidDemoKey) {
    return c.json(
      {
        error: 'Unauthorized across GCP ERP boundary',
        hint: 'Provide Authorization: Bearer <GCP OIDC ID Token> or X-Demo-Boundary-Key',
      },
      401
    );
  }
  await next();
});

app.use('/audit', async (c, next) => {
  const authHeader = c.req.header('authorization');
  const demoKey = c.req.header('x-demo-boundary-key');
  const hasBearer = Boolean(authHeader?.startsWith('Bearer '));
  const hasValidDemoKey = demoKey === DEMO_BOUNDARY_KEY;

  if (!hasBearer && !hasValidDemoKey) {
    return c.json(
      {
        error: 'Unauthorized across GCP ERP boundary',
      },
      401
    );
  }
  await next();
});

app.get('/health', (c) => {
  return c.json({
    status: 'ok',
    service: 'contractguard-gcp-erp-service',
    region: process.env.K_SERVICE ? 'gcp-cloud-run' : 'local-cloud-run-stub',
    catalogVersion,
    auditCount: auditLedger.length,
    timestamp: new Date().toISOString(),
  });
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
  const body = (await c.req.json()) as {
    runId?: string;
    skus?: string[];
    simulateTransient503?: boolean;
  };

  const runId = body.runId || 'anonymous-run';
  const skus = Array.isArray(body.skus) ? body.skus : [];
  const simulateTransient503 = Boolean(body.simulateTransient503);

  const attempt = (transientAttemptCounter.get(runId) ?? 0) + 1;
  transientAttemptCounter.set(runId, attempt);

  // ARCH DECISION: Deterministically fail attempts 1 and 2 with HTTP 503 when
  // chaos mode is enabled so Vercel Workflow SDK's durable step retry recovers
  // automatically on attempt 3 without losing prior LLM extraction state.
  if (simulateTransient503 && attempt < 3) {
    console.warn(
      `[gcp-erp-service] Returning simulated 503 for runId=${runId} (attempt ${attempt}/3)`
    );
    return c.json(
      {
        error: 'GCP Cloud Spanner read replica temporarily unavailable (simulated 503)',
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
  const body = (await c.req.json()) as Omit<AuditRecord, 'auditId' | 'recordedAt'>;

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

console.log(
  `[gcp-erp-service] Starting GCP ERP System of Record stub on http://localhost:${PORT}`
);

serve({
  fetch: app.fetch,
  port: PORT,
});
