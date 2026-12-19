import fs from 'node:fs/promises';
import path from 'node:path';
import {
  getRemoteRun,
  isMockErpMode,
  listRemoteRuns,
  putRemoteRun,
} from '@/lib/gcp-client';
import type {
  AiGatewayTelemetry,
  StepStatus,
  WorkflowRunRecord,
  WorkflowStepEvent,
} from '@/lib/schemas';
import { isProductionDeployment } from '@/lib/security';

/**
 * Cross-instance workflow run metadata store.
 *
 * ARCH DECISION:
 * - In production on Vercel (multi-instance Fluid Compute), persist workflow run
 *   snapshots over the authenticated GCP Cloud Run ERP boundary (`/runs`) so
 *   route handlers, polling requests, and Workflow SDK step workers all read
 *   consistent state with zero extra third-party database vendors.
 * - In local development (or offline `next build` prerendering, or Vercel Preview
 *   with `GCP_AUTH_MODE=mock`), fall back cleanly to `/tmp/contractguard-runs.json`
 *   with restrictive `0o600` permissions.
 */
const STORE_PATH = path.join('/tmp', 'contractguard-runs.json');

interface StoreFile {
  runs: WorkflowRunRecord[];
}

function shouldUseRemoteStore(): boolean {
  return (
    isProductionDeployment() &&
    !isMockErpMode() &&
    Boolean(process.env.GCP_ERP_BASE_URL)
  );
}

export function createInitialSteps(): WorkflowStepEvent[] {
  return [
    {
      id: 'extract',
      label: 'AI Gateway Extraction',
      status: 'pending',
      attempts: 0,
    },
    {
      id: 'erp_match',
      label: 'GCP ERP Catalog Match',
      status: 'pending',
      attempts: 0,
    },
    {
      id: 'evaluate',
      label: 'Policy Variance Engine',
      status: 'pending',
      attempts: 0,
    },
    {
      id: 'hitl',
      label: 'Durable HITL Approval Hook',
      status: 'pending',
      attempts: 0,
    },
    {
      id: 'audit',
      label: 'GCP Compliance Audit Write',
      status: 'pending',
      attempts: 0,
    },
  ];
}

async function readLocalStore(): Promise<StoreFile> {
  try {
    const raw = await fs.readFile(STORE_PATH, 'utf8');
    const parsed = JSON.parse(raw) as StoreFile;
    if (Array.isArray(parsed.runs)) {
      return parsed;
    }
  } catch {
    // Store file does not exist yet
  }
  return { runs: [] };
}

async function writeLocalStore(store: StoreFile): Promise<void> {
  const tmpPath = `${STORE_PATH}.${process.pid}.${Date.now()}.tmp`;
  await fs.writeFile(tmpPath, JSON.stringify(store, null, 2), {
    encoding: 'utf8',
    mode: 0o600,
  });
  await fs.rename(tmpPath, STORE_PATH);
}

export async function createRunRecord(
  record: WorkflowRunRecord
): Promise<WorkflowRunRecord> {
  if (shouldUseRemoteStore()) {
    return await putRemoteRun(record);
  }

  const store = await readLocalStore();
  store.runs.unshift(record);
  store.runs = store.runs.slice(0, 30);
  await writeLocalStore(store);
  return record;
}

export async function listRunRecords(): Promise<WorkflowRunRecord[]> {
  if (shouldUseRemoteStore()) {
    try {
      return await listRemoteRuns();
    } catch (err) {
      // Allow offline `next build` prerendering to succeed gracefully
      console.warn('[run-store] Remote listRuns unavailable, returning empty:', err);
      return [];
    }
  }

  const store = await readLocalStore();
  return store.runs;
}

export async function getRunRecord(
  runId: string
): Promise<WorkflowRunRecord | null> {
  if (shouldUseRemoteStore()) {
    return await getRemoteRun(runId);
  }

  const store = await readLocalStore();
  return store.runs.find((r) => r.runId === runId) ?? null;
}

export async function updateRunRecord(
  runId: string,
  updater: (current: WorkflowRunRecord) => WorkflowRunRecord
): Promise<WorkflowRunRecord | null> {
  if (shouldUseRemoteStore()) {
    const existing = await getRemoteRun(runId);
    if (!existing) return null;
    const updated = updater({
      ...existing,
      updatedAt: new Date().toISOString(),
    });
    return await putRemoteRun(updated);
  }

  const store = await readLocalStore();
  const idx = store.runs.findIndex((r) => r.runId === runId);
  if (idx === -1) return null;

  const updated = updater({
    ...store.runs[idx],
    updatedAt: new Date().toISOString(),
  });
  store.runs[idx] = updated;
  await writeLocalStore(store);
  return updated;
}

export async function patchStepState(
  runId: string,
  stepId: WorkflowStepEvent['id'],
  patch: Partial<WorkflowStepEvent> & { status?: StepStatus }
): Promise<WorkflowRunRecord | null> {
  return updateRunRecord(runId, (current) => ({
    ...current,
    steps: current.steps.map((step) =>
      step.id === stepId ? { ...step, ...patch } : step
    ),
  }));
}

export async function getLatestAiTelemetry(): Promise<AiGatewayTelemetry | null> {
  const runs = await listRunRecords();
  for (const run of runs) {
    if (run.aiTelemetry) return run.aiTelemetry;
  }
  return null;
}
