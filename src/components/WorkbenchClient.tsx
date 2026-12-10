'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Play,
  SlidersHorizontal,
  Shield,
  CheckCircle2,
  XCircle,
  Clock,
  RefreshCw,
  PauseCircle,
  AlertTriangle,
  Sparkles,
  FileText,
  Receipt,
  Cpu,
  Layers,
  Loader2,
} from 'lucide-react';
import { SAMPLE_CONTRACTS } from '@/lib/sample-contracts';
import type {
  AiGatewayTelemetry,
  RunStatus,
  WorkflowRunRecord,
  WorkflowStepEvent,
} from '@/lib/schemas';
import { ArchitectureDrawer } from './ArchitectureDrawer';
import { HitlApprovalCard } from './HitlApprovalCard';

interface AuthTelemetryClient {
  mode: 'oidc' | 'dev';
  label: string;
  targetUrl: string;
  wifConfigured: boolean;
  serviceAccountEmail?: string;
}

interface WorkbenchClientProps {
  initialRuns: WorkflowRunRecord[];
  initialAuthTelemetry: AuthTelemetryClient;
  initialLatestAiTelemetry: AiGatewayTelemetry | null;
  catalogSlot: React.ReactNode;
}

function getRunStatusBadge(status: RunStatus) {
  switch (status) {
    case 'COMPLETED':
      return 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300';
    case 'AWAITING_HUMAN_REVIEW':
      return 'border-amber-500/50 bg-amber-500/15 text-amber-300';
    case 'FAILED':
      return 'border-rose-500/40 bg-rose-500/10 text-rose-300';
    default:
      return 'border-amber-500/35 bg-amber-500/10 text-amber-200';
  }
}

function getStepIcon(status: WorkflowStepEvent['status']) {
  switch (status) {
    case 'completed':
      return <CheckCircle2 className="h-4 w-4 text-emerald-400" />;
    case 'running':
      return <Loader2 className="h-4 w-4 animate-spin text-amber-400" />;
    case 'retrying':
      return <RefreshCw className="h-4 w-4 animate-spin text-amber-400" />;
    case 'waiting_hitl':
      return <PauseCircle className="h-4 w-4 text-amber-400" />;
    case 'failed':
      return <XCircle className="h-4 w-4 text-rose-400" />;
    case 'skipped':
      return <CheckCircle2 className="h-4 w-4 text-zinc-500" />;
    default:
      return <Clock className="h-4 w-4 text-zinc-600" />;
  }
}

export function WorkbenchClient({
  initialRuns,
  initialAuthTelemetry,
  initialLatestAiTelemetry,
  catalogSlot,
}: WorkbenchClientProps) {
  const [runs, setRuns] = useState<WorkflowRunRecord[]>(initialRuns);
  const [selectedRunId, setSelectedRunId] = useState<string | null>(
    initialRuns[0]?.runId ?? null
  );
  const [authTelemetry, setAuthTelemetry] =
    useState<AuthTelemetryClient>(initialAuthTelemetry);
  const [latestAiTelemetry, setLatestAiTelemetry] =
    useState<AiGatewayTelemetry | null>(initialLatestAiTelemetry);

  // Contract submission form state
  const [selectedScenarioId, setSelectedScenarioId] = useState<string>(
    SAMPLE_CONTRACTS[0].id
  );
  const [rawContractText, setRawContractText] = useState<string>(
    SAMPLE_CONTRACTS[0].rawText
  );
  const [scenarioTitle, setScenarioTitle] = useState<string>(
    SAMPLE_CONTRACTS[0].title
  );

  // Chaos drawer controls
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [simulatePrimaryModelFailure, setSimulatePrimaryModelFailure] =
    useState(false);
  const [simulateTransient503, setSimulateTransient503] = useState(false);

  const [isStarting, setIsStarting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const fetchRuns = useCallback(async () => {
    try {
      const res = await fetch('/api/contracts', { cache: 'no-store' });
      if (!res.ok) return;
      const data = (await res.json()) as {
        runs: WorkflowRunRecord[];
        authTelemetry: AuthTelemetryClient;
        latestAiTelemetry: AiGatewayTelemetry | null;
      };
      setRuns(data.runs);
      setAuthTelemetry(data.authTelemetry);
      setLatestAiTelemetry(data.latestAiTelemetry);
    } catch {
      // Transient polling errors ignored
    }
  }, []);

  const hasInFlightRuns = useMemo(
    () =>
      runs.some(
        (r) =>
          r.status !== 'COMPLETED' &&
          r.status !== 'FAILED' &&
          r.status !== 'AWAITING_HUMAN_REVIEW'
      ),
    [runs]
  );

  // Poll rapidly while a workflow is actively executing; gentle poll if awaiting HITL
  useEffect(() => {
    if (!hasInFlightRuns) return;
    const timer = setInterval(() => {
      void fetchRuns();
    }, 1000);
    return () => clearInterval(timer);
  }, [hasInFlightRuns, fetchRuns]);

  const activeRun = useMemo(() => {
    if (!runs.length) return null;
    if (selectedRunId) {
      return runs.find((r) => r.runId === selectedRunId) ?? runs[0];
    }
    return runs[0];
  }, [runs, selectedRunId]);

  function handleSelectScenario(id: string) {
    const scenario = SAMPLE_CONTRACTS.find((s) => s.id === id);
    if (!scenario) return;
    setSelectedScenarioId(scenario.id);
    setScenarioTitle(scenario.title);
    setRawContractText(scenario.rawText);
    setSimulateTransient503(scenario.defaultSimulateTransient503);
    setSubmitError(null);
  }

  async function handleStartReview() {
    setIsStarting(true);
    setSubmitError(null);

    try {
      const res = await fetch('/api/contracts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          rawContractText,
          scenarioId: selectedScenarioId,
          scenarioTitle,
          simulatePrimaryModelFailure,
          simulateTransient503,
        }),
      });

      const data = (await res.json()) as {
        runId?: string;
        run?: WorkflowRunRecord;
        error?: string;
      };

      if (!res.ok || !data.run) {
        throw new Error(data.error || `Failed to start workflow (${res.status})`);
      }

      setRuns((prev) => [data.run!, ...prev]);
      setSelectedRunId(data.run.runId);
      // Kick immediate refresh to catch early step transitions
      setTimeout(() => void fetchRuns(), 450);
    } catch (err) {
      setSubmitError(
        err instanceof Error ? err.message : 'Unable to start contract review'
      );
    } finally {
      setIsStarting(false);
    }
  }

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100">
      {/* Top Enterprise Header Bar */}
      <header className="sticky top-0 z-30 border-b border-zinc-800/90 bg-zinc-950/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-[1600px] flex-wrap items-center justify-between gap-3 px-4 py-3 lg:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-amber-500/40 bg-amber-500/10 text-amber-400">
              <Shield className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-base font-semibold tracking-tight text-zinc-100">
                  ContractGuard
                </h1>
                <span className="rounded-full border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-amber-300">
                  Vercel × GCP Workbench
                </span>
              </div>
              <p className="text-xs text-zinc-400">
                Enterprise Contract-Matching &amp; Durable HITL Approval Engine
              </p>
            </div>
          </div>

          {/* Live Telemetry Strip & Drawer Toggle */}
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-500/35 bg-amber-500/10 px-2.5 py-1 text-[11px] font-medium text-amber-200">
              <Layers className="h-3 w-3 text-amber-400" />
              Auth: <strong className="font-mono">{authTelemetry.label}</strong>
            </span>

            {latestAiTelemetry && (
              <span className="hidden items-center gap-1.5 rounded-full border border-zinc-700/80 bg-zinc-900 px-2.5 py-1 text-[11px] text-zinc-300 sm:inline-flex">
                <Cpu className="h-3 w-3 text-amber-400" />
                Model:{' '}
                <code className="font-mono text-amber-300">
                  {latestAiTelemetry.servedModel}
                </code>
              </span>
            )}

            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              className="inline-flex items-center gap-2 rounded-lg border border-amber-500/50 bg-amber-500/15 px-3 py-1.5 text-xs font-semibold text-amber-200 transition hover:border-amber-400 hover:bg-amber-500/25"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              Architecture &amp; Resilience
              {(simulatePrimaryModelFailure || simulateTransient503) && (
                <span className="flex h-2 w-2 rounded-full bg-amber-400" />
              )}
            </button>
          </div>
        </div>
      </header>

      {/* Main 3-Column Enterprise Workbench Grid */}
      <main className="mx-auto grid max-w-[1600px] grid-cols-1 gap-5 px-4 py-5 lg:grid-cols-12 lg:px-6">
        {/* LEFT COLUMN: Canned Scenarios & Contract Submission */}
        <section className="flex flex-col gap-4 lg:col-span-3">
          <div className="rounded-2xl border border-zinc-800/90 bg-zinc-900/70 p-4 shadow-xl shadow-black/20">
            <div className="flex items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 text-sm font-semibold text-zinc-100">
                <FileText className="h-4 w-4 text-amber-400" />
                Canned Vendor Scenarios
              </h2>
              <span className="rounded-full border border-amber-500/35 bg-amber-500/10 px-2 py-0.5 text-[10px] font-medium text-amber-300">
                Sample Fixtures
              </span>
            </div>

            <div className="mt-3 space-y-2">
              {SAMPLE_CONTRACTS.map((sample) => {
                const isSelected = selectedScenarioId === sample.id;
                return (
                  <button
                    key={sample.id}
                    type="button"
                    onClick={() => handleSelectScenario(sample.id)}
                    className={`w-full rounded-xl border p-3 text-left transition ${
                      isSelected
                        ? 'border-amber-500/60 bg-amber-500/10'
                        : 'border-zinc-800 bg-zinc-950/60 hover:border-zinc-700'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-zinc-100">
                        {sample.title}
                      </span>
                      <span
                        className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-medium ${
                          isSelected
                            ? 'border-amber-400/50 bg-amber-500/20 text-amber-200'
                            : 'border-amber-500/30 bg-amber-500/10 text-amber-300/90'
                        }`}
                      >
                        {sample.badgeLabel}
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] text-zinc-400">
                      {sample.subtitle}
                    </p>
                    <p className="mt-1 text-[10px] text-zinc-500">
                      {sample.expectedPath}
                    </p>
                  </button>
                );
              })}
            </div>

            {/* Raw Contract Textarea */}
            <div className="mt-4">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="contract-input"
                  className="text-xs font-medium text-zinc-300"
                >
                  Raw Vendor Contract Text
                </label>
                <span className="text-[10px] text-zinc-500">
                  Editable before run
                </span>
              </div>
              <textarea
                id="contract-input"
                rows={10}
                value={rawContractText}
                onChange={(e) => setRawContractText(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-zinc-800 bg-zinc-950 p-3 font-mono text-[11px] leading-relaxed text-zinc-200 outline-none transition focus:border-amber-500/60"
              />
            </div>

            {/* Active Chaos Flag Pills */}
            {(simulatePrimaryModelFailure || simulateTransient503) && (
              <div className="mt-3 flex flex-wrap gap-1.5">
                {simulatePrimaryModelFailure && (
                  <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/40 bg-amber-500/15 px-2.5 py-0.5 text-[10px] font-medium text-amber-300">
                    <Sparkles className="h-3 w-3" />
                    Chaos: Primary Model Failover
                  </span>
                )}
                {simulateTransient503 && (
                  <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/40 bg-amber-500/15 px-2.5 py-0.5 text-[10px] font-medium text-amber-300">
                    <RefreshCw className="h-3 w-3" />
                    Chaos: GCP 503 Retry (2x)
                  </span>
                )}
              </div>
            )}

            {submitError && (
              <div className="mt-3 flex items-center gap-2 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span>{submitError}</span>
              </div>
            )}

            <button
              type="button"
              onClick={handleStartReview}
              disabled={isStarting || rawContractText.trim().length < 20}
              className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-amber-500 px-4 py-2.5 text-xs font-semibold text-zinc-950 shadow-lg shadow-amber-950/30 transition hover:bg-amber-400 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isStarting ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Play className="h-4 w-4 fill-current" />
              )}
              {isStarting ? 'Starting Durable Workflow...' : 'Run Contract Review'}
            </button>
          </div>
        </section>

        {/* CENTER COLUMN: Live Durable Workflow Timeline, Variance Table & HITL Card */}
        <section className="flex flex-col gap-4 lg:col-span-6">
          {/* Run Switcher Strip */}
          {runs.length > 0 && (
            <div className="flex items-center gap-2 overflow-x-auto pb-1">
              {runs.slice(0, 6).map((run) => {
                const isSelected = activeRun?.runId === run.runId;
                return (
                  <button
                    key={run.runId}
                    type="button"
                    onClick={() => setSelectedRunId(run.runId)}
                    className={`flex shrink-0 items-center gap-2 rounded-xl border px-3 py-1.5 text-xs transition ${
                      isSelected
                        ? 'border-amber-500/60 bg-amber-500/10 text-amber-200'
                        : 'border-zinc-800 bg-zinc-900/70 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200'
                    }`}
                  >
                    <span className="max-w-[160px] truncate font-medium">
                      {run.scenarioTitle}
                    </span>
                    <span
                      className={`rounded-full border px-1.5 py-0.5 text-[10px] font-mono ${getRunStatusBadge(
                        run.status
                      )}`}
                    >
                      {run.status === 'AWAITING_HUMAN_REVIEW'
                        ? 'HITL PAUSED'
                        : run.status}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {!activeRun ? (
            <div className="flex min-h-[540px] flex-col items-center justify-center rounded-2xl border border-dashed border-zinc-800 bg-zinc-900/30 p-8 text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-amber-500/30 bg-amber-500/10 text-amber-400">
                <Play className="h-5 w-5" />
              </div>
              <h2 className="mt-4 text-base font-semibold text-zinc-100">
                Ready for Durable Contract Reconciliation
              </h2>
              <p className="mt-2 max-w-md text-xs leading-relaxed text-zinc-400">
                Select one of the three canned vendor scenarios on the left and
                click <strong className="text-amber-300">Run Contract Review</strong>{' '}
                to execute structured AI Gateway extraction, resilient GCP Cloud
                Run pricing lookup, and durable Human-in-the-Loop approval.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Active Run Header & Step Timeline */}
              <div className="rounded-2xl border border-zinc-800/90 bg-zinc-900/70 p-4 shadow-xl shadow-black/20">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <h2 className="text-sm font-semibold text-zinc-100">
                        {activeRun.scenarioTitle}
                      </h2>
                      <span
                        className={`rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-semibold ${getRunStatusBadge(
                          activeRun.status
                        )}`}
                      >
                        {activeRun.status}
                      </span>
                    </div>
                    <p className="mt-1 font-mono text-[11px] text-zinc-500">
                      Run ID: {activeRun.runId}
                      {activeRun.extractedContract
                        ? ` · Contract: ${activeRun.extractedContract.contractId}`
                        : ''}
                    </p>
                  </div>

                  {/* AI Gateway Telemetry Pill */}
                  {activeRun.aiTelemetry && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/40 bg-amber-500/10 px-2.5 py-0.5 font-mono text-[11px] text-amber-200">
                        <Cpu className="h-3 w-3 text-amber-400" />
                        {activeRun.aiTelemetry.servedModel}
                      </span>
                      {activeRun.aiTelemetry.fallbackTriggered && (
                        <span className="rounded-full border border-amber-400/60 bg-amber-500/20 px-2 py-0.5 text-[10px] font-semibold text-amber-200">
                          AI Gateway Failover
                        </span>
                      )}
                      {typeof activeRun.aiTelemetry.totalTokens === 'number' && (
                        <span className="rounded-full border border-zinc-700 bg-zinc-950 px-2 py-0.5 font-mono text-[10px] text-zinc-400">
                          {activeRun.aiTelemetry.totalTokens} tok ·{' '}
                          {activeRun.aiTelemetry.latencyMs}ms
                        </span>
                      )}
                    </div>
                  )}
                </div>

                {/* Error Banner (Strict Fail-Fast) */}
                {activeRun.status === 'FAILED' && activeRun.errorMessage && (
                  <div className="mt-3 flex items-start gap-2.5 rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-200">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
                    <div>
                      <p className="font-semibold text-rose-300">
                        Workflow Failed Fast
                      </p>
                      <p className="mt-0.5 leading-relaxed text-rose-200/90">
                        {activeRun.errorMessage}
                      </p>
                    </div>
                  </div>
                )}

                {/* 5-Stage Durable Step Timeline */}
                <ol className="mt-4 space-y-2">
                  {activeRun.steps.map((step, index) => (
                    <li
                      key={step.id}
                      className={`flex items-start justify-between gap-3 rounded-xl border px-3 py-2.5 text-xs ${
                        step.status === 'waiting_hitl' ||
                        step.status === 'retrying'
                          ? 'border-amber-500/45 bg-amber-500/10'
                          : step.status === 'failed'
                            ? 'border-rose-500/40 bg-rose-500/10'
                            : 'border-zinc-800/80 bg-zinc-950/60'
                      }`}
                    >
                      <div className="flex items-start gap-2.5">
                        <div className="mt-0.5 shrink-0">
                          {getStepIcon(step.status)}
                        </div>
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-medium text-zinc-100">
                              {index + 1}. {step.label}
                            </span>
                            {step.attempts > 1 && (
                              <span className="rounded-full border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-amber-300">
                                Attempt {step.attempts}
                              </span>
                            )}
                          </div>
                          {step.detail && (
                            <p className="mt-0.5 text-[11px] text-zinc-400">
                              {step.detail}
                            </p>
                          )}
                        </div>
                      </div>

                      {typeof step.durationMs === 'number' && (
                        <span className="shrink-0 font-mono text-[11px] text-zinc-500">
                          {step.durationMs}ms
                        </span>
                      )}
                    </li>
                  ))}
                </ol>
              </div>

              {/* Interactive HITL Approval Card when Suspended */}
              {activeRun.status === 'AWAITING_HUMAN_REVIEW' && (
                <HitlApprovalCard
                  run={activeRun}
                  onResumed={() => {
                    void fetchRuns();
                    setTimeout(() => void fetchRuns(), 800);
                  }}
                />
              )}

              {/* Line-Item SKU Variance Table */}
              {activeRun.discrepancyReport && (
                <div className="rounded-2xl border border-zinc-800/90 bg-zinc-900/70 p-4 shadow-xl shadow-black/20">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-semibold text-zinc-100">
                        Line-Item Pricing Reconciliation
                      </h3>
                      <p className="mt-0.5 text-xs text-zinc-400">
                        {activeRun.extractedContract?.vendorName} ·{' '}
                        {activeRun.extractedContract?.slaSummary}
                      </p>
                    </div>
                    <span
                      className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                        activeRun.discrepancyReport.policyOutcome ===
                        'AUTO_APPROVED'
                          ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                          : 'border-amber-500/50 bg-amber-500/15 text-amber-300'
                      }`}
                    >
                      {activeRun.discrepancyReport.policyOutcome}
                    </span>
                  </div>

                  <div className="mt-3 overflow-x-auto">
                    <table className="w-full border-collapse text-left text-xs">
                      <thead>
                        <tr className="border-b border-zinc-800 text-[11px] text-zinc-500">
                          <th className="py-2 pr-3 font-medium">SKU</th>
                          <th className="py-2 pr-3 font-medium">Qty</th>
                          <th className="py-2 pr-3 text-right font-medium">
                            Contract
                          </th>
                          <th className="py-2 pr-3 text-right font-medium">
                            GCP Master
                          </th>
                          <th className="py-2 pr-3 text-right font-medium">
                            Variance
                          </th>
                          <th className="py-2 text-right font-medium">
                            Policy
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-zinc-800/70">
                        {activeRun.discrepancyReport.items.map((item) => (
                          <tr key={item.sku} className="text-zinc-200">
                            <td className="py-2.5 pr-3">
                              <div className="font-mono font-semibold text-amber-300">
                                {item.sku}
                              </div>
                              <div className="max-w-[200px] truncate text-[11px] text-zinc-500">
                                {item.description}
                              </div>
                            </td>
                            <td className="py-2.5 pr-3 font-mono text-zinc-400">
                              {item.quantity} {item.uom}
                            </td>
                            <td className="py-2.5 pr-3 text-right font-mono">
                              ${item.contractUnitPrice.toFixed(2)}
                            </td>
                            <td className="py-2.5 pr-3 text-right font-mono text-zinc-400">
                              {item.catalogUnitPrice !== null
                                ? `$${item.catalogUnitPrice.toFixed(2)}`
                                : 'NOT FOUND'}
                            </td>
                            <td className="py-2.5 pr-3 text-right font-mono">
                              {item.variancePct !== null ? (
                                <span
                                  className={
                                    Math.abs(item.variancePct) > 5
                                      ? 'font-semibold text-amber-300'
                                      : 'text-emerald-300'
                                  }
                                >
                                  {item.variancePct > 0 ? '+' : ''}
                                  {item.variancePct.toFixed(2)}%
                                </span>
                              ) : (
                                <span className="font-semibold text-rose-400">
                                  N/A
                                </span>
                              )}
                            </td>
                            <td className="py-2.5 text-right">
                              <span
                                className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-medium ${
                                  item.status === 'WITHIN_POLICY'
                                    ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300'
                                    : item.status === 'EXCEEDS_THRESHOLD'
                                      ? 'border-amber-500/45 bg-amber-500/15 text-amber-300'
                                      : 'border-rose-500/45 bg-rose-500/15 text-rose-300'
                                }`}
                              >
                                {item.status === 'WITHIN_POLICY'
                                  ? 'Within ±5%'
                                  : item.status === 'EXCEEDS_THRESHOLD'
                                    ? '> 5% Flag'
                                    : 'Unknown SKU'}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* Immutable GCP Audit Receipt */}
              {activeRun.auditReceipt && (
                <div className="rounded-2xl border border-emerald-500/35 bg-emerald-500/5 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Receipt className="h-4 w-4 text-emerald-400" />
                      <h3 className="text-sm font-semibold text-emerald-200">
                        GCP Compliance Audit Record Committed
                      </h3>
                    </div>
                    <span className="rounded-full border border-amber-500/40 bg-amber-500/10 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-amber-300">
                      {activeRun.auditReceipt.auditId}
                    </span>
                  </div>
                  <div className="mt-2.5 grid gap-2 text-xs text-zinc-300 sm:grid-cols-3">
                    <div>
                      <span className="block text-[10px] text-zinc-500">
                        Final Decision
                      </span>
                      <span className="font-mono font-semibold text-emerald-300">
                        {activeRun.auditReceipt.decision}
                      </span>
                    </div>
                    <div>
                      <span className="block text-[10px] text-zinc-500">
                        Recorded Reviewer
                      </span>
                      <span>{activeRun.auditReceipt.reviewer}</span>
                    </div>
                    <div>
                      <span className="block text-[10px] text-zinc-500">
                        Contract Value
                      </span>
                      <span className="font-mono">
                        $
                        {activeRun.auditReceipt.totalContractValue.toLocaleString(
                          'en-US',
                          { minimumFractionDigits: 2 }
                        )}
                      </span>
                    </div>
                  </div>
                  <p className="mt-2 border-t border-emerald-500/20 pt-2 text-[11px] text-zinc-400">
                    Audit Note: {activeRun.auditReceipt.note}
                  </p>
                </div>
              )}
            </div>
          )}
        </section>

        {/* RIGHT COLUMN: Cached GCP Master Catalog Panel ('use cache' Server Component) */}
        <section className="lg:col-span-3">{catalogSlot}</section>
      </main>

      {/* Slide-over Architecture & Resilience Drawer */}
      <ArchitectureDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        simulatePrimaryModelFailure={simulatePrimaryModelFailure}
        onTogglePrimaryModelFailure={setSimulatePrimaryModelFailure}
        simulateTransient503={simulateTransient503}
        onToggleTransient503={setSimulateTransient503}
        authTelemetry={authTelemetry}
        latestAiTelemetry={latestAiTelemetry}
      />
    </div>
  );
}
