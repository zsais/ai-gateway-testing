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
          'X-Analyst-Role': 'procurement-analyst',
        },
        body: JSON.stringify({
          decision,
          reviewer: reviewer.trim(),
          note: note.trim(),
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
    <div className="rounded-2xl border border-amber-500/50 bg-gradient-to-b from-amber-500/12 to-zinc-900/90 p-4 shadow-lg shadow-amber-950/20">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <PauseCircle className="h-5 w-5 text-amber-400" />
          <h3 className="text-sm font-semibold text-amber-200">
            Human-in-the-Loop Approval Required
          </h3>
        </div>
        <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/40 bg-amber-500/15 px-2.5 py-0.5 text-[11px] font-medium text-amber-300">
          Durably Suspended · 0 Active CPU
        </span>
      </div>

      <p className="mt-2 text-xs leading-relaxed text-zinc-300">
        {run.discrepancyReport?.policyReason ||
          'Pricing variance or unlisted SKU exceeded automated approval thresholds.'}{' '}
        Submitting a decision calls{' '}
        <code className="font-mono text-amber-300">resumeHook()</code> and
        commits the final audit record across the boundary to GCP Cloud Run.
      </p>

      {run.hookToken && (
        <div className="mt-3 flex items-center gap-2 rounded-lg border border-amber-500/30 bg-zinc-950/80 px-3 py-2 text-[11px]">
          <KeyRound className="h-3.5 w-3.5 shrink-0 text-amber-400" />
          <span className="text-zinc-400">Hook Token:</span>
          <code className="truncate font-mono text-amber-300">
            {run.hookToken}
          </code>
        </div>
      )}

      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <div>
          <label
            htmlFor="hitl-reviewer"
            className="block text-[11px] font-medium text-zinc-400"
          >
            Approving Analyst
          </label>
          <input
            id="hitl-reviewer"
            type="text"
            value={reviewer}
            onChange={(e) => setReviewer(e.target.value)}
            className="mt-1 w-full rounded-lg border border-zinc-700/80 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 outline-none transition focus:border-amber-500/70"
          />
        </div>
        <div>
          <label
            htmlFor="hitl-note"
            className="block text-[11px] font-medium text-zinc-400"
          >
            Compliance Audit Note (written to GCP)
          </label>
          <input
            id="hitl-note"
            type="text"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            className="mt-1 w-full rounded-lg border border-zinc-700/80 bg-zinc-950 px-3 py-2 text-xs text-zinc-100 outline-none transition focus:border-amber-500/70"
          />
        </div>
      </div>

      {error && (
        <div className="mt-3 flex items-center gap-2 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <div className="mt-4 flex flex-wrap items-center gap-2.5">
        <button
          type="button"
          onClick={() => submitDecision('APPROVE')}
          disabled={Boolean(submitting) || !reviewer.trim() || !note.trim()}
          className="inline-flex flex-1 items-center justify-center gap-2 rounded-lg border border-amber-400/60 bg-amber-500 px-4 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-amber-400 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {submitting === 'APPROVE' ? (
            <Send className="h-3.5 w-3.5 animate-pulse" />
          ) : (
            <CheckCircle2 className="h-3.5 w-3.5" />
          )}
          {submitting === 'APPROVE'
            ? 'Resuming Workflow...'
            : 'Approve Exception & Write GCP Audit'}
        </button>

        <button
          type="button"
          onClick={() => submitDecision('REJECT')}
          disabled={Boolean(submitting) || !reviewer.trim() || !note.trim()}
          className="inline-flex items-center justify-center gap-2 rounded-lg border border-rose-500/50 bg-rose-500/10 px-4 py-2 text-xs font-semibold text-rose-300 transition hover:bg-rose-500/20 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <XCircle className="h-3.5 w-3.5" />
          {submitting === 'REJECT' ? 'Resuming...' : 'Reject Contract'}
        </button>
      </div>
    </div>
  );
}
