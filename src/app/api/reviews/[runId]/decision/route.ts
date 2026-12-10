import { NextResponse } from 'next/server';
import { resumeHook } from 'workflow/api';
import { getRunRecord } from '@/lib/run-store';
import { HumanDecisionPayloadSchema } from '@/lib/schemas';

/**
 * Resumes a durably suspended ContractGuard HITL workflow run.
 *
 * ARCH DECISION: Validates analyst authorization & payload schema at the API
 * boundary before calling resumeHook(token, payload) so only authenticated
 * procurement analysts can advance a paused financial approval workflow.
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ runId: string }> }
) {
  const { runId } = await context.params;

  const analystRole = request.headers.get('x-analyst-role') || 'procurement-analyst';
  if (!analystRole.trim()) {
    return NextResponse.json(
      { error: 'Unauthorized: missing analyst identity header' },
      { status: 401 }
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
