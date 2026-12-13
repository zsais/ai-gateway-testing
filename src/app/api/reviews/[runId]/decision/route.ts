import { NextResponse } from 'next/server';
import { resumeHook } from 'workflow/api';
import { getRunRecord } from '@/lib/run-store';
import { HumanDecisionPayloadSchema } from '@/lib/schemas';
import {
  assertSameOriginCsrf,
  verifyRequestDemoSession,
} from '@/lib/security';

const RUN_ID_PATTERN = /^run_[a-z0-9]+_[a-f0-9]{8}$/;

/**
 * Resumes a durably suspended ContractGuard HITL workflow run.
 *
 * ARCH DECISION: Verifies demo session authentication, same-origin CSRF,
 * runId format, and Zod payload schema at the API boundary before calling
 * resumeHook(token, payload).
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ runId: string }> }
) {
  const session = await verifyRequestDemoSession(request);
  if (!session.authorized) {
    return NextResponse.json(
      { error: session.reason },
      { status: session.status, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const csrf = assertSameOriginCsrf(request);
  if (!csrf.ok) {
    return NextResponse.json({ error: csrf.reason }, { status: 403 });
  }

  const { runId } = await context.params;
  if (!RUN_ID_PATTERN.test(runId)) {
    return NextResponse.json(
      { error: 'Invalid workflow run ID format' },
      { status: 400 }
    );
  }

  const run = await getRunRecord(runId);
  if (!run) {
    return NextResponse.json(
      { error: `Workflow run ${runId} not found` },
      { status: 404 }
    );
  }

  if (run.status !== 'AWAITING_HUMAN_REVIEW' || !run.hookToken) {
    return NextResponse.json(
      {
        error: `Run ${runId} is not awaiting human review (current status: ${run.status})`,
      },
      { status: 409 }
    );
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json(
      { error: 'Invalid JSON request body' },
      { status: 400 }
    );
  }

  const parsed = HumanDecisionPayloadSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Invalid decision payload', details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  await resumeHook(run.hookToken, parsed.data);

  return NextResponse.json({
    resumed: true,
    runId,
    hookToken: run.hookToken,
    decision: parsed.data.decision,
    reviewer: parsed.data.reviewer,
  });
}
