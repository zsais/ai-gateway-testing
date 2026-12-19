import { getVercelOidcToken } from '@vercel/oidc';
import { ExternalAccountClient, Impersonated } from 'google-auth-library';
import type {
  AuditReceipt,
  ErpCatalogResponse,
  ErpMatchResponse,
  WorkflowRunRecord,
} from '@/lib/schemas';
import {
  mockFetchErpCatalog,
  mockMatchErpCatalogSkus,
  mockPostErpAuditRecord,
  mockSimulateErpCatalogMutation,
} from '@/lib/mock-erp';
import { isMockErpAllowed, isProductionDeployment } from '@/lib/security';

export type GcpAuthMode = 'oidc' | 'dev' | 'mock';

export interface AuthTelemetry {
  mode: GcpAuthMode;
  label: string;
  targetUrl: string;
  wifConfigured: boolean;
  serviceAccountEmail?: string;
}

const REQUEST_TIMEOUT_MS = 10_000;

export function getGcpAuthMode(): GcpAuthMode {
  const raw = process.env.GCP_AUTH_MODE?.trim().toLowerCase();
  if (raw === 'oidc') return 'oidc';
  if (raw === 'mock') return 'mock';
  return 'dev';
}

export function isMockErpMode(): boolean {
  return getGcpAuthMode() === 'mock' && isMockErpAllowed();
}

export function getGcpErpBaseUrl(): string {
  const configured = process.env.GCP_ERP_BASE_URL?.trim();

  if (isProductionDeployment()) {
    if (!configured) {
      throw new Error(
        'GCP_ERP_BASE_URL must be configured in production deployments.'
      );
    }
    let parsed: URL;
    try {
      parsed = new URL(configured);
    } catch {
      throw new Error('GCP_ERP_BASE_URL must be a valid HTTPS URL.');
    }
    if (
      parsed.protocol !== 'https:' ||
      parsed.hostname === 'localhost' ||
      parsed.hostname === '127.0.0.1' ||
      parsed.hostname === '::1'
    ) {
      throw new Error(
        'GCP_ERP_BASE_URL must use a public https:// Cloud Run endpoint in production.'
      );
    }
    return configured.replace(/\/$/, '');
  }

  return (configured || 'http://localhost:8080').replace(/\/$/, '');
}

export function getAuthTelemetry(): AuthTelemetry {
  const mode = getGcpAuthMode();
  const wifConfigured = Boolean(
    process.env.GCP_PROJECT_NUMBER &&
      process.env.GCP_WIF_POOL_ID &&
      process.env.GCP_WIF_PROVIDER_ID &&
      process.env.GCP_SERVICE_ACCOUNT_EMAIL
  );

  if (isMockErpMode()) {
    return {
      mode: 'mock',
      label: 'Mock ERP (Preview)',
      targetUrl: 'mock://in-process-erp (Preview)',
      wifConfigured: false,
    };
  }

  // ARCH DECISION: Redact internal Cloud Run hostname and service account email
  // from browser-facing telemetry in production.
  if (isProductionDeployment()) {
    return {
      mode,
      label: mode === 'oidc' ? 'OIDC WIF' : 'Misconfigured (OIDC Required)',
      targetUrl: 'gcp-cloud-run://contractguard-erp (IAM Protected)',
      wifConfigured,
    };
  }

  return {
    mode,
    label: mode === 'oidc' ? 'OIDC WIF' : 'Shared Secret Fallback',
    targetUrl: getGcpErpBaseUrl(),
    wifConfigured,
    serviceAccountEmail: process.env.GCP_SERVICE_ACCOUNT_EMAIL || undefined,
  };
}

/**
 * Mints a short-lived Google-signed OIDC ID Token for invoking a private
 * Google Cloud Run service using Vercel OIDC + GCP Workload Identity Federation.
 *
 * ARCH DECISION:
 * 1. Never call getVercelOidcToken() at module top-level — always invoke inside
 *    the per-request subject_token_supplier so tokens stay scoped to the active
 *    request / workflow step and never go stale across warm lambdas.
 * 2. Cloud Run IAM requires an OIDC ID Token (`aud = GCP_ERP_BASE_URL`), not a
 *    standard OAuth2 access token. We exchange the Vercel JWT via GCP STS
 *    (ExternalAccountClient) and impersonate the GCP Service Account
 *    (`Impersonated.fetchIdToken`) with zero static JSON service account keys.
 */
async function mintCloudRunIdToken(targetAudience: string): Promise<string> {
  const projectNumber = process.env.GCP_PROJECT_NUMBER;
  const poolId = process.env.GCP_WIF_POOL_ID;
  const providerId = process.env.GCP_WIF_PROVIDER_ID;
  const serviceAccountEmail = process.env.GCP_SERVICE_ACCOUNT_EMAIL;

  if (!projectNumber || !poolId || !providerId || !serviceAccountEmail) {
    throw new Error(
      'GCP_AUTH_MODE=oidc requires GCP_PROJECT_NUMBER, GCP_WIF_POOL_ID, GCP_WIF_PROVIDER_ID, and GCP_SERVICE_ACCOUNT_EMAIL.'
    );
  }

  const externalClient = ExternalAccountClient.fromJSON({
    type: 'external_account',
    audience: `//iam.googleapis.com/projects/${projectNumber}/locations/global/workloadIdentityPools/${poolId}/providers/${providerId}`,
    subject_token_type: 'urn:ietf:params:oauth:token-type:jwt',
    token_url: 'https://sts.googleapis.com/v1/token',
    subject_token_supplier: {
      // Dynamically retrieve Vercel's short-lived OIDC JWT on demand
      getSubjectToken: async () => {
        return await getVercelOidcToken();
      },
    },
  });

  if (!externalClient) {
    throw new Error(
      'Failed to initialize Google ExternalAccountClient for Workload Identity Federation.'
    );
  }

  const impersonatedClient = new Impersonated({
    sourceClient: externalClient,
    targetPrincipal: serviceAccountEmail,
    delegates: [],
    targetScopes: ['https://www.googleapis.com/auth/cloud-platform'],
    lifetime: 300,
  });

  return await impersonatedClient.fetchIdToken(targetAudience, {
    includeEmail: true,
  });
}

async function buildBoundaryHeaders(): Promise<Record<string, string>> {
  const mode = getGcpAuthMode();
  const baseUrl = getGcpErpBaseUrl();

  // Fail closed in production: never allow downgrade to shared-secret dev or mock mode
  if (isProductionDeployment() && mode !== 'oidc') {
    throw new Error(
      'Production deployments require GCP_AUTH_MODE=oidc. Shared-secret dev and mock fallbacks are disabled.'
    );
  }

  if (mode === 'oidc') {
    const idToken = await mintCloudRunIdToken(baseUrl);
    return {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
      'X-ContractGuard-Auth-Mode': 'oidc-wif',
    };
  }

  // ARCH DECISION: Local / zero-friction dev fallback using a shared header
  // so local development can exercise the real HTTP boundary without GCP IAM setup.
  const demoKey = process.env.DEMO_BOUNDARY_KEY || 'cg-demo-boundary-secret';
  return {
    'Content-Type': 'application/json',
    'X-Demo-Boundary-Key': demoKey,
    'X-ContractGuard-Auth-Mode': 'dev-shared-secret',
  };
}

export async function fetchErpCatalog(): Promise<ErpCatalogResponse> {
  if (isMockErpMode()) {
    return mockFetchErpCatalog();
  }

  const baseUrl = getGcpErpBaseUrl();
  const headers = await buildBoundaryHeaders();

  const res = await fetch(`${baseUrl}/catalog`, {
    method: 'GET',
    headers,
    cache: 'no-store',
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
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
  if (isMockErpMode()) {
    return mockSimulateErpCatalogMutation();
  }

  const baseUrl = getGcpErpBaseUrl();
  const headers = await buildBoundaryHeaders();

  const res = await fetch(`${baseUrl}/catalog/simulate-update`, {
    method: 'POST',
    headers,
    cache: 'no-store',
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });

  if (!res.ok) {
    throw new Error(
      `GCP ERP /catalog/simulate-update failed with HTTP ${res.status}`
    );
  }

  return res.json();
}

export async function matchErpCatalogSkus(payload: {
  runId: string;
  skus: string[];
  simulateTransient503: boolean;
}): Promise<ErpMatchResponse> {
  if (isMockErpMode()) {
    return mockMatchErpCatalogSkus(payload);
  }

  const baseUrl = getGcpErpBaseUrl();
  const headers = await buildBoundaryHeaders();

  const res = await fetch(`${baseUrl}/catalog/match`, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
    cache: 'no-store',
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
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
  if (isMockErpMode()) {
    return mockPostErpAuditRecord(payload);
  }

  const baseUrl = getGcpErpBaseUrl();
  const headers = await buildBoundaryHeaders();

  const res = await fetch(`${baseUrl}/audit`, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
    cache: 'no-store',
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });

  if (!res.ok) {
    throw new Error(`GCP ERP /audit failed with HTTP ${res.status}`);
  }

  return res.json();
}

// =============================================================================
// Cross-Instance Workflow Run Store over the Authenticated GCP Cloud Run Boundary
// =============================================================================

export async function listRemoteRuns(): Promise<WorkflowRunRecord[]> {
  const baseUrl = getGcpErpBaseUrl();
  const headers = await buildBoundaryHeaders();

  const res = await fetch(`${baseUrl}/runs`, {
    method: 'GET',
    headers,
    cache: 'no-store',
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });

  if (!res.ok) {
    throw new Error(`GCP ERP GET /runs failed with HTTP ${res.status}`);
  }

  const data = (await res.json()) as { runs?: WorkflowRunRecord[] };
  return Array.isArray(data.runs) ? data.runs : [];
}

export async function getRemoteRun(
  runId: string
): Promise<WorkflowRunRecord | null> {
  const baseUrl = getGcpErpBaseUrl();
  const headers = await buildBoundaryHeaders();

  const res = await fetch(`${baseUrl}/runs/${encodeURIComponent(runId)}`, {
    method: 'GET',
    headers,
    cache: 'no-store',
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });

  if (res.status === 404) return null;
  if (!res.ok) {
    throw new Error(`GCP ERP GET /runs/${runId} failed with HTTP ${res.status}`);
  }

  return (await res.json()) as WorkflowRunRecord;
}

export async function putRemoteRun(
  record: WorkflowRunRecord
): Promise<WorkflowRunRecord> {
  const baseUrl = getGcpErpBaseUrl();
  const headers = await buildBoundaryHeaders();

  const res = await fetch(
    `${baseUrl}/runs/${encodeURIComponent(record.runId)}`,
    {
      method: 'PUT',
      headers,
      body: JSON.stringify(record),
      cache: 'no-store',
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    }
  );

  if (!res.ok) {
    throw new Error(
      `GCP ERP PUT /runs/${record.runId} failed with HTTP ${res.status}`
    );
  }

  return (await res.json()) as WorkflowRunRecord;
}
