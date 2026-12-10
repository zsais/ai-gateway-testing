import fs from 'node:fs/promises';
import path from 'node:path';
import type {
  AiGatewayTelemetry,
  StepStatus,
  WorkflowRunRecord,
  WorkflowStepEvent,
} from '@/lib/schemas';

/**
 * Lightweight durable-enough run metadata store for MVP UI polling.
 *
 * ARCH DECISION: Persist workflow run snapshots atomically to /tmp JSON rather
 * than a module-level Map so Next.js 16 route handlers and Workflow SDK step
 * invocations share consistent state across worker module boundaries in dev
 * and warm serverless containers.
 */
const STORE_PATH = path.join('/tmp', 'contractguard-runs.json');

interface StoreFile {
  runs: WorkflowRunRecord[];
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

async function readStore(): Promise<StoreFile> {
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

async function writeStore(store: StoreFile): Promise<void> {
  const tmpPath = `${STORE_PATH}.${process.pid}.${Date.now()}.tmp`;
  await fs.writeFile(tmpPath, JSON.stringify(store, null, 2), 'utf8');
  await fs.rename(tmpPath, STORE_PATH);
}

export async function createRunRecord(
  record: WorkflowRunRecord
): Promise<WorkflowRunRecord> {
  const store = await readStore();
  store.runs.unshift(record);
  store.runs = store.runs.slice(0, 30);
  await writeStore(store);
  return record;
}

export async function listRunRecords(): Promise<WorkflowRunRecord[]> {
  const store = await readStore();
  return store.runs;
}

export async function getRunRecord(
  runId: string
): Promise<WorkflowRunRecord | null> {
  const store = await readStore();
  return store.runs.find((r) => r.runId === runId) ?? null;
}

export async function updateRunRecord(
  runId: string,
  updater: (current: WorkflowRunRecord) => WorkflowRunRecord
): Promise<WorkflowRunRecord | null> {
  const store = await readStore();
  const idx = store.runs.findIndex((r) => r.runId === runId);
  if (idx === -1) return null;

  const updated = updater({
    ...store.runs[idx],
    updatedAt: new Date().toISOString(),
  });
  store.runs[idx] = updated;
  await writeStore(store);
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
