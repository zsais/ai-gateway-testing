import { NextResponse } from 'next/server';
import { getHookByToken, resumeHook } from 'workflow/api';
import { z } from 'zod';
import { getRunRecord } from '@/lib/run-store';
import { HumanDecisionPayloadSchema } from '@/lib/schemas';
import {
  assertSameOriginCsrf,
  verifyRequestDemoSession,
} from '@/lib/security';

const RUN_ID_PATTERN = /^run_[a-z0-9]+_([a-f0-9]{8})$/;
const HOOK_TOKEN_PATTERN = /^review:[a-zA-Z0-9_-]+:([a-f0-9]{8})$/;

const DecisionRequestSchema = HumanDecisionPayloadSchema.extend({
  hookToken: z.string().regex(HOOK_TOKEN_PATTERN).optional(),
});

/**
 * Resumes a durably suspended ContractGuard HITL workflow run.
 *
 * ARCH DECISION: Verifies demo session authentication, same-origin CSRF,
 * runId format, and Zod payload schema at the API boundary before calling
 * resumeHook(token, payload). When running without a remote run store (e.g.,
 * Vercel Preview mock mode), resolves the durable hook directly from Vercel
 * Workflows via getHookByToken() after verifying the runKey matches runId.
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
  const runIdMatch = RUN_ID_PATTERN.exec(runId);
  if (!runIdMatch) {
    return NextResponse.json(
      { error: 'Invalid workflow run ID format' },
      { status: 400 }
    );
  }
  const expectedRunKey = runIdMatch[1];

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return NextResponse.json(
      { error: 'Invalid JSON request body' },
      { status: 400 }
    );
  }

  const parsed = DecisionRequestSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Invalid decision payload', details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const decisionPayload = {
    decision: parsed.data.decision,
    reviewer: parsed.data.reviewer,
    note: parsed.data.note,
  };

  const run = await getRunRecord(runId);
  if (run && run.status === 'AWAITING_HUMAN_REVIEW' && run.hookToken) {
    await resumeHook(run.hookToken, decisionPayload);

    return NextResponse.json({
      resumed: true,
      runId,
      hookToken: run.hookToken,
      decision: decisionPayload.decision,
      reviewer: decisionPayload.reviewer,
    });
  }

  // Resolve the durable hook directly from Vercel Workflows via getHookByToken()
  // (handles cross-instance Preview/mock deployments where /tmp is not shared).
  const providedHookToken = parsed.data.hookToken;
  const tokenMatch = providedHookToken
    ? HOOK_TOKEN_PATTERN.exec(providedHookToken)
    : null;
  if (providedHookToken && tokenMatch && tokenMatch[1] === expectedRunKey) {
    try {
      const hook = await getHookByToken(providedHookToken);
      await resumeHook(hook, decisionPayload);

      return NextResponse.json({
        resumed: true,
        runId,
        hookToken: providedHookToken,
        decision: decisionPayload.decision,
        reviewer: decisionPayload.reviewer,
      });
    } catch {
      return NextResponse.json(
        { error: `Active HITL hook not found for run ${runId}` },
        { status: 404 }
      );
    }
  }

  if (run) {
    return NextResponse.json(
      {
        error: `Run ${runId} is not awaiting human review (current status: ${run.status})`,
      },
      { status: 409 }
    );
  }

  return NextResponse.json(
    { error: `Workflow run ${runId} not found` },
    { status: 404 }
  );
}
