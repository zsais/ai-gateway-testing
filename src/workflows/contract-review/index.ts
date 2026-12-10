import { createHook } from 'workflow';
import type { AuditReceipt, HumanDecisionPayload } from '@/lib/schemas';
import {
  commitAuditRecordStep,
  evaluateDiscrepanciesStep,
  extractContractStep,
  fetchErpPricingStep,
  markAwaitingHumanReviewStep,
  recordHumanDecisionStep,
} from './steps';

export interface ContractReviewWorkflowInput {
  runId: string;
  runKey: string;
  rawContractText: string;
  simulatePrimaryModelFailure: boolean;
  simulateTransient503: boolean;
}

/**
 * Durable Contract Review Workflow with Human-in-the-Loop (HITL) Suspension.
 *
 * ARCH DECISION: Keep the `'use workflow'` orchestrator cleanly separated from
 * `'use step'` side-effecting functions so Vercel Workflow DevKit can replay
 * deterministic orchestration state across retries and zero-CPU hook suspensions.
 */
export async function contractReviewWorkflow(
  input: ContractReviewWorkflowInput
): Promise<AuditReceipt> {
  'use workflow';

  // Step 1: Extract structured contract terms & SKUs via Vercel AI Gateway
  const extracted = await extractContractStep({
    runId: input.runId,
    rawContractText: input.rawContractText,
    simulatePrimaryModelFailure: input.simulatePrimaryModelFailure,
  });

  // Step 2: Match extracted SKUs across the GCP Cloud Run ERP boundary (auto-retries 503)
  const erpMatch = await fetchErpPricingStep({
    runId: input.runId,
    skus: extracted.lineItems.map((item) => item.sku),
    simulateTransient503: input.simulateTransient503,
  });

  // Step 3: Evaluate pricing variances against ±5% enterprise compliance policy
  const report = await evaluateDiscrepanciesStep({
    runId: input.runId,
    extracted,
    erpMatch,
  });

  let finalDecision: 'AUTO_APPROVED' | 'APPROVED' | 'REJECTED' = 'AUTO_APPROVED';
  let reviewer = 'ContractGuard Policy Engine';
  let note = report.policyReason;

  // Step 4: Durable HITL suspension via deterministic createHook() when flagged
  if (report.policyOutcome === 'NEEDS_APPROVAL') {
    const safeContractId = extracted.contractId.replace(/[^a-zA-Z0-9_-]/g, '-');
    const hookToken = `review:${safeContractId}:${input.runKey}`;

    const hook = createHook<HumanDecisionPayload>({
      token: hookToken,
    });

    await markAwaitingHumanReviewStep({
      runId: input.runId,
      hookToken,
    });

    // Workflow suspends durably here with zero active CPU until resumeHook() fires
    const humanDecision = await hook;

    await recordHumanDecisionStep({
      runId: input.runId,
      decision: humanDecision,
    });

    finalDecision =
      humanDecision.decision === 'APPROVE' ? 'APPROVED' : 'REJECTED';
    reviewer = humanDecision.reviewer;
    note = humanDecision.note;
  }

  // Step 5: Persist final audit decision back to the GCP ERP System of Record
  const receipt = await commitAuditRecordStep({
    runId: input.runId,
    extracted,
    report,
    finalDecision,
    reviewer,
    note,
  });

  return receipt;
}
