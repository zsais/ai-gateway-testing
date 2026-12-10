import type {
  AuditReceipt,
  ErpCatalogResponse,
  ErpMatchResponse,
} from '@/lib/schemas';

export type GcpAuthMode = 'oidc' | 'dev';

export interface AuthTelemetry {
  mode: GcpAuthMode;
  label: string;
  targetUrl: string;
  wifConfigured: boolean;
}

export function getGcpErpBaseUrl(): string {
  return (process.env.GCP_ERP_BASE_URL || 'http://localhost:8080').replace(/\/$/, '');
}

export function getAuthTelemetry(): AuthTelemetry {
  const mode: GcpAuthMode =
    process.env.GCP_AUTH_MODE === 'oidc' ? 'oidc' : 'dev';
  const wifConfigured = Boolean(
    process.env.GCP_PROJECT_NUMBER &&
      process.env.GCP_WIF_POOL_ID &&
      process.env.GCP_WIF_PROVIDER_ID &&
      process.env.GCP_SERVICE_ACCOUNT_EMAIL
  );

  return {
    mode,
    label: mode === 'oidc' ? 'OIDC WIF (Keyless)' : 'Shared Secret Fallback',
    targetUrl: getGcpErpBaseUrl(),
    wifConfigured,
  };
}

async function buildBoundaryHeaders(): Promise<Record<string, string>> {
  const demoKey = process.env.DEMO_BOUNDARY_KEY || 'cg-demo-boundary-secret';
  return {
    'Content-Type': 'application/json',
    'X-Demo-Boundary-Key': demoKey,
  };
}

export async function fetchErpCatalog(): Promise<ErpCatalogResponse> {
  const baseUrl = getGcpErpBaseUrl();
  const headers = await buildBoundaryHeaders();

  const res = await fetch(`${baseUrl}/catalog`, {
    method: 'GET',
    headers,
    cache: 'no-store',
  });

  if (!res.ok) {
    throw new Error(`GCP ERP /catalog failed with HTTP ${res.status}`);
  }

  const data = (await res.json()) as ErpCatalogResponse;
  return { ...data, source: 'gcp-live' };
}

export async function simulateErpCatalogMutation(): Promise<{
  updated: boolean;
  catalogVersion: number;
  updatedAt: string;
  adjustedSku: string;
  newUnitPrice: number;
}> {
  const baseUrl = getGcpErpBaseUrl();
  const headers = await buildBoundaryHeaders();

  const res = await fetch(`${baseUrl}/catalog/simulate-update`, {
    method: 'POST',
    headers,
    cache: 'no-store',
  });

  if (!res.ok) {
    throw new Error(`GCP ERP /catalog/simulate-update failed with HTTP ${res.status}`);
  }

  return res.json();
}

export async function matchErpCatalogSkus(payload: {
  runId: string;
  skus: string[];
  simulateTransient503: boolean;
}): Promise<ErpMatchResponse> {
  const baseUrl = getGcpErpBaseUrl();
  const headers = await buildBoundaryHeaders();

  const res = await fetch(`${baseUrl}/catalog/match`, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
    cache: 'no-store',
  });

  if (!res.ok) {
    const bodyText = await res.text().catch(() => '');
    const err = new Error(
      `GCP ERP /catalog/match returned HTTP ${res.status}: ${bodyText}`
    ) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }

  return res.json();
}

export async function postErpAuditRecord(
  payload: Omit<AuditReceipt, 'auditId' | 'recordedAt'>
): Promise<AuditReceipt> {
  const baseUrl = getGcpErpBaseUrl();
  const headers = await buildBoundaryHeaders();

  const res = await fetch(`${baseUrl}/audit`, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
    cache: 'no-store',
  });

  if (!res.ok) {
    throw new Error(`GCP ERP /audit failed with HTTP ${res.status}`);
  }

  return res.json();
}
