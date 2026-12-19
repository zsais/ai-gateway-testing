import { z } from 'zod';

/**
 * Shared Zod schemas & TypeScript contracts for ContractGuard.
 * Used across Vercel Workflow steps, AI SDK Output.object() extraction,
 * GCP ERP boundary calls, and the Analyst Workbench UI.
 */

export const ExtractedLineItemSchema = z.object({
  sku: z
    .string()
    .describe('Exact uppercase SKU identifier as printed in the vendor contract (e.g., MED-GLOVE-NIT-L)'),
  description: z.string().describe('Human-readable item or service description'),
  unitPrice: z.number().positive().describe('Contracted unit price in USD'),
  quantity: z.number().positive().describe('Contracted quantity'),
  uom: z.string().describe('Unit of measure (e.g., CASE, BOX, SHIPMENT, PALLET, UNIT)'),
});

export const ExtractedContractSchema = z.object({
  vendorName: z.string().max(200).describe('Legal or trade name of the vendor'),
  contractId: z.string().max(100).describe('Contract or addendum reference identifier'),
  effectiveDate: z.string().max(64).describe('Contract effective date (ISO YYYY-MM-DD if present)'),
  expirationDate: z.string().max(64).describe('Contract expiration or renewal date'),
  slaSummary: z.string().max(500).describe('Concise 1-sentence summary of SLA / delivery commitments'),
  lineItems: z.array(ExtractedLineItemSchema).min(1).max(100),
});

export type ExtractedLineItem = z.infer<typeof ExtractedLineItemSchema>;
export type ExtractedContract = z.infer<typeof ExtractedContractSchema>;

export interface ErpCatalogItem {
  sku: string;
  description: string;
  category: string;
  unitPrice: number;
  uom: string;
  currency: 'USD';
  maxAllowedVariancePct: number;
  lastUpdated: string;
}

export interface ErpCatalogResponse {
  service: string;
  catalogVersion: number;
  updatedAt: string;
  items: ErpCatalogItem[];
  source?: 'gcp-live' | 'build-fallback';
}

export interface ErpMatchEntry {
  requestedSku: string;
  found: boolean;
  catalogItem: ErpCatalogItem | null;
}

export interface ErpMatchResponse {
  runId: string;
  catalogVersion: number;
  attemptsRequired: number;
  recoveredFromTransientFailure: boolean;
  matchedAt: string;
  matches: ErpMatchEntry[];
}

export const LineItemVarianceSchema = z.object({
  sku: z.string(),
  description: z.string(),
  quantity: z.number(),
  uom: z.string(),
  contractUnitPrice: z.number(),
  catalogUnitPrice: z.number().nullable(),
  varianceDollars: z.number().nullable(),
  variancePct: z.number().nullable(),
  extendedContractValue: z.number(),
  extendedCatalogValue: z.number().nullable(),
  status: z.enum(['WITHIN_POLICY', 'EXCEEDS_THRESHOLD', 'UNKNOWN_SKU']),
});

export const DiscrepancyReportSchema = z.object({
  policyOutcome: z.enum(['AUTO_APPROVED', 'NEEDS_APPROVAL']),
  policyReason: z.string(),
  thresholdPct: z.number(),
  maxAbsVariancePct: z.number(),
  unknownSkuCount: z.number(),
  flaggedItemCount: z.number(),
  totalContractValue: z.number(),
  totalCatalogBaseline: z.number(),
  items: z.array(LineItemVarianceSchema),
});

export type LineItemVariance = z.infer<typeof LineItemVarianceSchema>;
export type DiscrepancyReport = z.infer<typeof DiscrepancyReportSchema>;

export const HumanDecisionPayloadSchema = z.object({
  decision: z.enum(['APPROVE', 'REJECT']),
  reviewer: z.string().min(2, 'Reviewer name is required').max(120),
  note: z.string().min(1, 'Audit note is required').max(1000),
});

export type HumanDecisionPayload = z.infer<typeof HumanDecisionPayloadSchema>;

export interface AuditReceipt {
  auditId: string;
  runId: string;
  contractId: string;
  vendorName: string;
  decision: 'AUTO_APPROVED' | 'APPROVED' | 'REJECTED';
  reviewer: string;
  note: string;
  maxAbsVariancePct: number;
  unknownSkuCount: number;
  totalContractValue: number;
  recordedAt: string;
}

export interface AiGatewayTelemetry {
  requestedModel: string;
  servedModel: string;
  fallbackModels: string[];
  fallbackTriggered: boolean;
  latencyMs: number;
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
}

export type StepStatus = 'pending' | 'running' | 'retrying' | 'waiting_hitl' | 'completed' | 'failed' | 'skipped';

export interface WorkflowStepEvent {
  id: 'extract' | 'erp_match' | 'evaluate' | 'hitl' | 'audit';
  label: string;
  status: StepStatus;
  attempts: number;
  startedAt?: string;
  completedAt?: string;
  durationMs?: number;
  detail?: string;
}

export type RunStatus =
  | 'QUEUED'
  | 'EXTRACTING'
  | 'MATCHING_ERP'
  | 'EVALUATING_POLICY'
  | 'AWAITING_HUMAN_REVIEW'
  | 'COMMITTING_AUDIT'
  | 'COMPLETED'
  | 'FAILED';

export interface WorkflowRunRecord {
  runId: string;
  runKey: string;
  workflowRunId?: string;
  scenarioId?: string;
  scenarioTitle: string;
  status: RunStatus;
  createdAt: string;
  updatedAt: string;
  chaosFlags: {
    simulatePrimaryModelFailure: boolean;
    simulateTransient503: boolean;
  };
  steps: WorkflowStepEvent[];
  aiTelemetry?: AiGatewayTelemetry;
  extractedContract?: ExtractedContract;
  erpMatch?: {
    catalogVersion: number;
    attemptsRequired: number;
    recoveredFromTransientFailure: boolean;
    matchedAt: string;
  };
  discrepancyReport?: DiscrepancyReport;
  hookToken?: string;
  humanDecision?: HumanDecisionPayload & { decidedAt: string };
  auditReceipt?: AuditReceipt;
  errorMessage?: string;
}

export type WorkflowStreamEvent =
  | {
      type: 'run_patch';
      patch: Partial<
        Pick<
          WorkflowRunRecord,
          | 'status'
          | 'extractedContract'
          | 'aiTelemetry'
          | 'erpMatch'
          | 'discrepancyReport'
          | 'hookToken'
          | 'humanDecision'
          | 'auditReceipt'
          | 'errorMessage'
        >
      >;
      updatedAt: string;
    }
  | {
      type: 'step_patch';
      stepId: WorkflowStepEvent['id'];
      patch: Partial<WorkflowStepEvent> & { status?: StepStatus };
      updatedAt: string;
    };
