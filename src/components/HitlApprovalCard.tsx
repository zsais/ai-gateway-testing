'use client';

import { useState } from 'react';
import {
  CheckCircle2,
  XCircle,
  PauseCircle,
  KeyRound,
  Send,
  AlertTriangle,
} from 'lucide-react';
import type { WorkflowRunRecord } from '@/lib/schemas';

interface HitlApprovalCardProps {
  run: WorkflowRunRecord;
  onResumed: () => void;
}

export function HitlApprovalCard({ run, onResumed }: HitlApprovalCardProps) {
  const [reviewer, setReviewer] = useState(
    'Sarah Chen (Sr. Procurement Analyst)'
  );
  const [note, setNote] = useState(
    'Verified regional cold-chain fuel uplift with vendor account director; approved for Q2 operational continuity.'
  );
  const [submitting, setSubmitting] = useState<'APPROVE' | 'REJECT' | null>(
    null
  );
  const [error, setError] = useState<string | null>(null);

  async function submitDecision(decision: 'APPROVE' | 'REJECT') {
    setSubmitting(decision);
    setError(null);

    try {
      const res = await fetch(`/api/reviews/${run.runId}/decision`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          decision,
          reviewer: reviewer.trim(),
          note: note.trim(),
          hookToken: run.hookToken,
        }),
      });

      const data = (await res.json()) as { resumed?: boolean; error?: string };
      if (!res.ok || !data.resumed) {
        throw new Error(data.error || `Decision failed (${res.status})`);
      }

      onResumed();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to resume workflow hook'
      );
    } finally {
      setSubmitting(null);
    }
  }

  return (
    <div className="rounded-lg border border-[var(--geist-success-border)] bg-[var(--geist-surface-elevated)] p-6 shadow-[var(--geist-shadow-md)]">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <PauseCircle className="h-5 w-5 text-[var(--geist-success)]" />
          <h3 className="text-base font-semibold text-[var(--geist-foreground)]">
            Human-in-the-Loop Approval Required
          </h3>
        </div>
        <span className="inline-flex items-center rounded-md border border-[var(--geist-success-border)] bg-[var(--geist-success-bg)] px-2.5 py-1 font-mono text-xs font-medium text-[var(--geist-success)]">
          Durably Suspended · 0 Active CPU
        </span>
      </div>

      <p className="mt-3 text-sm leading-relaxed text-[var(--geist-muted)]">
        {run.discrepancyReport?.policyReason ||
          'Pricing variance or unlisted SKU exceeded automated approval thresholds.'}{' '}
        Submitting a decision calls{' '}
        <code className="rounded bg-[var(--geist-surface)] px-1.5 py-0.5 font-mono text-xs text-[var(--geist-foreground)]">
          resumeHook()
        </code>{' '}
        and commits the final audit record across the boundary to GCP Cloud Run.
      </p>

      {run.hookToken && (
        <div className="mt-4 flex items-center gap-2 rounded-lg border border-[var(--geist-border)] bg-[var(--geist-surface)] px-3.5 py-2.5 text-xs">
          <KeyRound className="h-3.5 w-3.5 shrink-0 text-[var(--geist-muted)]" />
          <span className="text-[var(--geist-muted)]">Hook Token</span>
          <code className="truncate font-mono text-[var(--geist-foreground)]">
            {run.hookToken}
          </code>
        </div>
      )}

      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <div>
          <label
            htmlFor="hitl-reviewer"
            className="block text-xs font-medium text-[var(--geist-secondary)]"
          >
            Approving Analyst
          </label>
          <input
            id="hitl-reviewer"
            type="text"
            value={reviewer}
            onChange={(e) => setReviewer(e.target.value)}
            className="mt-1.5 w-full rounded-lg border border-[var(--geist-border)] bg-[var(--geist-background)] px-3 py-2 text-sm text-[var(--geist-foreground)] outline-none transition focus:border-[var(--geist-foreground)]"
          />
        </div>
        <div>
          <label
            htmlFor="hitl-note"
            className="block text-xs font-medium text-[var(--geist-secondary)]"
          >
            Compliance Audit Note (written to GCP)
          </label>
          <input
            id="hitl-note"
            type="text"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            className="mt-1.5 w-full rounded-lg border border-[var(--geist-border)] bg-[var(--geist-background)] px-3 py-2 text-sm text-[var(--geist-foreground)] outline-none transition focus:border-[var(--geist-foreground)]"
          />
        </div>
      </div>

      {error && (
        <div className="mt-4 flex items-center gap-2 rounded-lg border border-[var(--geist-error-border)] bg-[var(--geist-error-bg)] px-3.5 py-2.5 text-xs text-[var(--geist-error)]">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <div className="mt-5 flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={() => submitDecision('APPROVE')}
          disabled={Boolean(submitting) || !reviewer.trim() || !note.trim()}
          className="inline-flex flex-1 items-center justify-center gap-2 rounded-lg bg-[var(--geist-success)] px-4 py-2.5 text-sm font-medium text-[var(--geist-on-accent)] transition hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--geist-success)] disabled:cursor-not-allowed disabled:opacity-50"
        >
          {submitting === 'APPROVE' ? (
            <Send className="h-4 w-4 animate-pulse" />
          ) : (
            <CheckCircle2 className="h-4 w-4" />
          )}
          {submitting === 'APPROVE'
            ? 'Resuming Workflow...'
            : 'Approve Exception & Write GCP Audit'}
        </button>

        <button
          type="button"
          onClick={() => submitDecision('REJECT')}
          disabled={Boolean(submitting) || !reviewer.trim() || !note.trim()}
          className="inline-flex items-center justify-center gap-2 rounded-lg border border-[var(--geist-error-border)] bg-[var(--geist-error-bg)] px-4 py-2.5 text-sm font-medium text-[var(--geist-error)] transition hover:border-[var(--geist-error)] disabled:cursor-not-allowed disabled:opacity-50"
        >
          <XCircle className="h-4 w-4" />
          {submitting === 'REJECT' ? 'Resuming...' : 'Reject Contract'}
        </button>
      </div>
    </div>
  );
}
