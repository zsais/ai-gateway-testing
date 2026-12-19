import crypto from 'node:crypto';
import type {
  AuditReceipt,
  ErpCatalogItem,
  ErpCatalogResponse,
  ErpMatchResponse,
} from '@/lib/schemas';

/**
 * In-process Mock ERP for non-production environments (local dev & Vercel Preview).
 * Mirrors the catalog, variance-matching, transient 503 chaos simulation, and
 * audit receipt behavior of `/gcp-erp-service` without requiring GCP Cloud Run.
 */

let catalogVersion = 1;
let catalogUpdatedAt = new Date().toISOString();

const mockCatalog: ErpCatalogItem[] = [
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

const transientAttemptCounter = new Map<string, number>();
const MAX_TRANSIENT_TRACKERS = 200;

export async function mockFetchErpCatalog(): Promise<ErpCatalogResponse> {
  return {
    service: 'Mock ERP Master Pricing Catalog (Preview)',
    catalogVersion,
    updatedAt: catalogUpdatedAt,
    items: mockCatalog.map((item) => ({ ...item })),
    source: 'gcp-live',
  };
}

export async function mockSimulateErpCatalogMutation(): Promise<{
  updated: boolean;
  catalogVersion: number;
  updatedAt: string;
  adjustedSku: string;
  newUnitPrice: number;
}> {
  catalogVersion += 1;
  catalogUpdatedAt = new Date().toISOString();

  const delta = catalogVersion % 2 === 0 ? 0.25 : -0.25;
  mockCatalog[0] = {
    ...mockCatalog[0],
    unitPrice: Number((mockCatalog[0].unitPrice + delta).toFixed(2)),
    lastUpdated: catalogUpdatedAt,
  };

  return {
    updated: true,
    catalogVersion,
    updatedAt: catalogUpdatedAt,
    adjustedSku: mockCatalog[0].sku,
    newUnitPrice: mockCatalog[0].unitPrice,
  };
}

export async function mockMatchErpCatalogSkus(payload: {
  runId: string;
  skus: string[];
  simulateTransient503: boolean;
}): Promise<ErpMatchResponse> {
  const { runId, skus, simulateTransient503 } = payload;
  const attempt = (transientAttemptCounter.get(runId) ?? 0) + 1;
  transientAttemptCounter.set(runId, attempt);
  if (transientAttemptCounter.size > MAX_TRANSIENT_TRACKERS) {
    const oldest = transientAttemptCounter.keys().next().value;
    if (oldest) transientAttemptCounter.delete(oldest);
  }

  if (simulateTransient503 && attempt < 3) {
    const err = new Error(
      `Mock ERP /catalog/match returned simulated HTTP 503 (attempt ${attempt}/3)`
    ) as Error & { status?: number };
    err.status = 503;
    throw err;
  }

  const catalogMap = new Map(
    mockCatalog.map((item) => [item.sku.toUpperCase(), item])
  );

  const matches = skus.map((sku) => {
    const normalized = sku.trim().toUpperCase();
    const record = catalogMap.get(normalized) ?? null;
    return {
      requestedSku: sku,
      found: Boolean(record),
      catalogItem: record ? { ...record } : null,
    };
  });

  return {
    runId,
    catalogVersion,
    attemptsRequired: attempt,
    recoveredFromTransientFailure: simulateTransient503 && attempt >= 3,
    matchedAt: new Date().toISOString(),
    matches,
  };
}

export async function mockPostErpAuditRecord(
  payload: Omit<AuditReceipt, 'auditId' | 'recordedAt'>
): Promise<AuditReceipt> {
  return {
    ...payload,
    auditId: `MOCK-AUD-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
    recordedAt: new Date().toISOString(),
  };
}
