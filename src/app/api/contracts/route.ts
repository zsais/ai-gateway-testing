import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { start } from 'workflow/api';
import { z } from 'zod';
import { getAuthTelemetry } from '@/lib/gcp-client';
import {
  createInitialSteps,
  createRunRecord,
  getLatestAiTelemetry,
  listRunRecords,
  updateRunRecord,
} from '@/lib/run-store';
import { contractReviewWorkflow } from '@/workflows/contract-review';

const StartContractReviewSchema = z.object({
  rawContractText: z.string().min(20, 'Contract text must be at least 20 characters'),
  scenarioId: z.string().optional(),
  scenarioTitle: z.string().optional(),
  simulatePrimaryModelFailure: z.boolean().optional().default(false),
  simulateTransient503: z.boolean().optional().default(false),
});

export async function GET() {
  const [runs, latestAiTelemetry] = await Promise.all([
    listRunRecords(),
    getLatestAiTelemetry(),
  ]);

  return NextResponse.json(
    {
      runs,
      authTelemetry: getAuthTelemetry(),
      latestAiTelemetry,
    },
    {
      headers: {
        'Cache-Control': 'no-store',
      },
    }
  );
}

export async function POST(request: Request) {
  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json(
      { error: 'Invalid JSON request body' },
      { status: 400 }
    );
  }

  const parsed = StartContractReviewSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Validation failed', details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const runKey = crypto.randomBytes(4).toString('hex');
  const runId = `run_${Date.now().toString(36)}_${runKey}`;
  const now = new Date().toISOString();

  const initialRecord = await createRunRecord({
    runId,
    runKey,
    scenarioId: parsed.data.scenarioId,
    scenarioTitle: parsed.data.scenarioTitle || 'Custom Vendor Contract',
    status: 'QUEUED',
    createdAt: now,
    updatedAt: now,
    chaosFlags: {
      simulatePrimaryModelFailure: parsed.data.simulatePrimaryModelFailure,
      simulateTransient503: parsed.data.simulateTransient503,
    },
    steps: createInitialSteps(),
  });

  // ARCH DECISION: Launch the durable workflow asynchronously via workflow/api start()
  // so the HTTP request returns immediately while execution survives timeouts/retries.
  const workflowRun = await start(contractReviewWorkflow, [
    {
      runId,
      runKey,
      rawContractText: parsed.data.rawContractText,
      simulatePrimaryModelFailure: parsed.data.simulatePrimaryModelFailure,
      simulateTransient503: parsed.data.simulateTransient503,
    },
  ]);

  const updated = await updateRunRecord(runId, (r) => ({
    ...r,
    workflowRunId: workflowRun.runId,
  }));

  return NextResponse.json(
    {
      runId,
      workflowRunId: workflowRun.runId,
      run: updated ?? initialRecord,
    },
    { status: 201 }
  );
}
