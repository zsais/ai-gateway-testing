'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Play,
  SlidersHorizontal,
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
  WorkflowStreamEvent,
} from '@/lib/schemas';
import { ArchitectureDrawer } from './ArchitectureDrawer';
import { HitlApprovalCard } from './HitlApprovalCard';
import { ThemeToggle } from './ThemeToggle';

interface AuthTelemetryClient {
  mode: 'oidc' | 'dev' | 'mock';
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
      return 'border-[var(--geist-success-border)] bg-[var(--geist-success-bg)] text-[var(--geist-success)]';
    case 'AWAITING_HUMAN_REVIEW':
      return 'border-[var(--geist-warning-border)] bg-[var(--geist-warning-bg)] text-[var(--geist-warning)]';
    case 'FAILED':
      return 'border-[var(--geist-error-border)] bg-[var(--geist-error-bg)] text-[var(--geist-error)]';
    default:
      return 'border-[var(--geist-cyan-border)] bg-[var(--geist-cyan-bg)] text-[var(--geist-cyan-text)]';
  }
}

function getStepIcon(status: WorkflowStepEvent['status']) {
  switch (status) {
    case 'completed':
      return <CheckCircle2 className="h-4 w-4 text-[var(--geist-success)]" />;
    case 'running':
      return (
        <Loader2 className="h-4 w-4 animate-spin text-[var(--geist-success)]" />
      );
    case 'retrying':
      return (
        <RefreshCw className="h-4 w-4 animate-spin text-[var(--geist-warning)]" />
      );
    case 'waiting_hitl':
      return <PauseCircle className="h-4 w-4 text-[var(--geist-warning)]" />;
    case 'failed':
      return <XCircle className="h-4 w-4 text-[var(--geist-error)]" />;
    case 'skipped':
      return <CheckCircle2 className="h-4 w-4 text-[var(--geist-muted)]" />;
    default:
      return <Clock className="h-4 w-4 text-[var(--geist-muted)]" />;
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

  const streamSourcesRef = useRef<Map<string, EventSource>>(new Map());

  const applyStreamEvent = useCallback(
    (runId: string, event: WorkflowStreamEvent) => {
      if (event.type === 'run_patch' && event.patch.aiTelemetry) {
        setLatestAiTelemetry(event.patch.aiTelemetry);
      }

      setRuns((prev) =>
        prev.map((run) => {
          if (run.runId !== runId) return run;
          if (event.type === 'run_patch') {
            return {
              ...run,
              ...event.patch,
              updatedAt: event.updatedAt,
            };
          }
          return {
            ...run,
            updatedAt: event.updatedAt,
            steps: run.steps.map((step) =>
              step.id === event.stepId ? { ...step, ...event.patch } : step
            ),
          };
        })
      );
    },
    []
  );

  const fetchRuns = useCallback(async () => {
    try {
      const res = await fetch('/api/contracts', { cache: 'no-store' });
      if (!res.ok) return;
      const data = (await res.json()) as {
        runs: WorkflowRunRecord[];
        authTelemetry: AuthTelemetryClient;
        latestAiTelemetry: AiGatewayTelemetry | null;
      };
      setRuns((prev) => {
        // Preserve any runs currently being streamed live in client state so a
        // stale /tmp snapshot in Preview mock mode never overwrites live stream updates.
        const activeStreamRunIds = new Set(
          prev
            .filter(
              (r) =>
                r.workflowRunId &&
                streamSourcesRef.current.has(r.workflowRunId)
            )
            .map((r) => r.runId)
        );
        if (activeStreamRunIds.size === 0) return data.runs;
        const prevById = new Map(prev.map((r) => [r.runId, r]));
        const merged = data.runs.map((r) =>
          activeStreamRunIds.has(r.runId) ? (prevById.get(r.runId) ?? r) : r
        );
        for (const localRun of prev) {
          if (
            activeStreamRunIds.has(localRun.runId) &&
            !merged.some((r) => r.runId === localRun.runId)
          ) {
            merged.unshift(localRun);
          }
        }
        return merged;
      });
      setAuthTelemetry(data.authTelemetry);
      if (data.latestAiTelemetry) {
        setLatestAiTelemetry(data.latestAiTelemetry);
      }
    } catch {
      // Transient polling errors ignored
    }
  }, []);

  // Subscribe to Vercel Workflow Streams (getRun().getReadable() via SSE) for
  // every non-terminal run that has a workflowRunId.
  useEffect(() => {
    const activeSources = streamSourcesRef.current;
    const activeWorkflowIds = new Set<string>();

    for (const run of runs) {
      const wfId = run.workflowRunId;
      if (!wfId) continue;
      if (run.status === 'COMPLETED' || run.status === 'FAILED') continue;

      activeWorkflowIds.add(wfId);
      if (activeSources.has(wfId)) continue;

      const source = new EventSource(
        `/api/workflows/${encodeURIComponent(wfId)}/stream`
      );
      activeSources.set(wfId, source);

      source.onmessage = (msg) => {
        try {
          const event = JSON.parse(msg.data) as WorkflowStreamEvent;
          applyStreamEvent(run.runId, event);
        } catch {
          // Ignore malformed chunk
        }
      };

      source.addEventListener('done', () => {
        source.close();
        activeSources.delete(wfId);
      });
    }

    // Close streams for runs that have reached COMPLETED or FAILED
    for (const [wfId, source] of activeSources.entries()) {
      if (!activeWorkflowIds.has(wfId)) {
        source.close();
        activeSources.delete(wfId);
      }
    }
  }, [runs, applyStreamEvent]);

  // Clean up all open Workflow Streams on unmount
  useEffect(() => {
    const activeSources = streamSourcesRef.current;
    return () => {
      for (const source of activeSources.values()) {
        source.close();
      }
      activeSources.clear();
    };
  }, []);

  const hasUnstreamedInFlightRuns = useMemo(
    () =>
      runs.some(
        (r) =>
          !r.workflowRunId &&
          r.status !== 'COMPLETED' &&
          r.status !== 'FAILED' &&
          r.status !== 'AWAITING_HUMAN_REVIEW'
      ),
    [runs]
  );

  // Fallback polling only if an in-flight run lacks a workflowRunId
  useEffect(() => {
    if (!hasUnstreamedInFlightRuns) return;
    const timer = setInterval(() => {
      void fetchRuns();
    }, 1000);
    return () => clearInterval(timer);
  }, [hasUnstreamedInFlightRuns, fetchRuns]);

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
        workflowRunId?: string;
        run?: WorkflowRunRecord;
        error?: string;
      };

      if (!res.ok || !data.run) {
        throw new Error(data.error || `Failed to start workflow (${res.status})`);
      }

      const newRun: WorkflowRunRecord = {
        ...data.run,
        workflowRunId: data.run.workflowRunId ?? data.workflowRunId,
      };
      setRuns((prev) => [newRun, ...prev]);
      setSelectedRunId(newRun.runId);
    } catch (err) {
      setSubmitError(
        err instanceof Error ? err.message : 'Unable to start contract review'
      );
    } finally {
      setIsStarting(false);
    }
  }

  return (
    <div className="min-h-dvh bg-[var(--geist-background)] text-[var(--geist-foreground)]">
      {/* Fixed Geist Header (avoids iPadOS/WebKit sticky + backdrop-blur scroll desync) */}
      <header className="fixed inset-x-0 top-0 z-30 border-b border-[var(--geist-border)] bg-[var(--geist-background)]">
        <div className="mx-auto flex h-16 max-w-4xl items-center justify-between gap-4 px-4 sm:px-6">
          {/* Vercel-style Monochrome Brand Lockup */}
          <div className="flex items-center gap-3">
            <svg
              aria-hidden="true"
              viewBox="0 0 76 65"
              className="h-4 w-4 shrink-0 fill-[var(--geist-foreground)]"
            >
              <path d="M37.5274 0L75.0548 65H0L37.5274 0Z" />
            </svg>
            <span
              aria-hidden="true"
              className="text-lg font-light text-[var(--geist-border-strong)] select-none"
            >
              /
            </span>
            <div className="flex items-center gap-2">
              <span className="text-sm font-semibold tracking-tight text-[var(--geist-foreground)]">
                ContractGuard
              </span>
              <span className="hidden rounded-md border border-[var(--geist-border)] bg-[var(--geist-surface)] px-2 py-0.5 font-mono text-[11px] text-[var(--geist-muted)] sm:inline-block">
                Vercel × GCP
              </span>
            </div>
          </div>

          {/* Right Controls: Telemetry, Architecture Drawer, Theme Toggle */}
          <div className="flex items-center gap-2">
            <span className="hidden items-center gap-1.5 rounded-md border border-[var(--geist-border)] bg-[var(--geist-surface)] px-2.5 py-1 text-xs text-[var(--geist-muted)] md:inline-flex">
              <Layers className="h-3.5 w-3.5 text-[var(--geist-success)]" />
              <span className="font-mono text-[var(--geist-foreground)]">
                {authTelemetry.label}
              </span>
            </span>

            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              className="inline-flex h-8 items-center gap-2 rounded-lg border border-[var(--geist-border)] bg-[var(--geist-surface-elevated)] px-3 text-xs font-medium text-[var(--geist-foreground)] transition hover:border-[var(--geist-border-strong)] hover:bg-[var(--geist-surface-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--geist-success)]"
            >
              <SlidersHorizontal className="h-3.5 w-3.5 text-[var(--geist-muted)]" />
              <span>Architecture &amp; Chaos</span>
              {(simulatePrimaryModelFailure || simulateTransient503) && (
                <span className="h-2 w-2 rounded-full bg-[var(--geist-success)]" />
              )}
            </button>

            <ThemeToggle />
          </div>
        </div>
      </header>

      {/* Main Centered Container (max-w-4xl mx-auto, pt-24 clears fixed 64px header) */}
      <main className="mx-auto max-w-4xl space-y-8 px-4 pt-24 pb-8 sm:px-6">
        {/* Page Heading & Live Telemetry Strip */}
        <section className="flex flex-col justify-between gap-4 border-b border-[var(--geist-border)] pb-6 sm:flex-row sm:items-end">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-[var(--geist-foreground)] sm:text-3xl">
              Contract Reconciliation Workbench
            </h1>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-[var(--geist-muted)]">
              Extract vendor pricing through Vercel AI Gateway, validate against
              the GCP Cloud Run master catalog, and commit durable
              human-in-the-loop approvals.
            </p>
          </div>

          {latestAiTelemetry && (
            <div className="inline-flex shrink-0 items-center gap-2 rounded-lg border border-[var(--geist-border)] bg-[var(--geist-surface)] px-3 py-1.5 text-xs text-[var(--geist-muted)]">
              <Cpu className="h-3.5 w-3.5 text-[var(--geist-success)]" />
              <span>Model</span>
              <code className="font-mono font-medium text-[var(--geist-foreground)]">
                {latestAiTelemetry.servedModel}
              </code>
            </div>
          )}
        </section>

        {/* Section 1: Canned Vendor Scenarios & Contract Input */}
        <section className="rounded-lg border border-[var(--geist-border)] bg-[var(--geist-surface-elevated)] p-6 shadow-[var(--geist-shadow-sm)]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <FileText className="h-4 w-4 text-[var(--geist-success)]" />
              <h2 className="text-lg font-semibold text-[var(--geist-foreground)]">
                Vendor Contract Scenarios
              </h2>
            </div>
            <span className="rounded-md border border-[var(--geist-border)] bg-[var(--geist-surface)] px-2 py-0.5 font-mono text-xs text-[var(--geist-muted)]">
              Sample Fixtures
            </span>
          </div>

          {/* Scenario Selector Grid */}
          <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-3">
            {SAMPLE_CONTRACTS.map((sample) => {
              const isSelected = selectedScenarioId === sample.id;
              return (
                <button
                  key={sample.id}
                  type="button"
                  onClick={() => handleSelectScenario(sample.id)}
                  className={`flex flex-col justify-between rounded-lg border p-4 text-left transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--geist-success)] ${
                    isSelected
                      ? 'border-[var(--geist-foreground)] bg-[var(--geist-surface)] shadow-[var(--geist-shadow-sm)]'
                      : 'border-[var(--geist-border)] bg-[var(--geist-background)] hover:border-[var(--geist-border-strong)]'
                  }`}
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-sm font-semibold text-[var(--geist-foreground)]">
                        {sample.title}
                      </span>
                    </div>
                    <p className="mt-1.5 text-xs leading-relaxed text-[var(--geist-muted)]">
                      {sample.subtitle}
                    </p>
                  </div>
                  <div className="mt-3 flex items-center justify-between gap-2 border-t border-[var(--geist-border)] pt-2.5">
                    <span
                      className={`rounded-md border px-2 py-0.5 font-mono text-[11px] font-medium ${
                        isSelected
                          ? 'border-[var(--geist-success-border)] bg-[var(--geist-success-bg)] text-[var(--geist-success)]'
                          : 'border-[var(--geist-border)] bg-[var(--geist-surface)] text-[var(--geist-muted)]'
                      }`}
                    >
                      {sample.badgeLabel}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Selected scenario expected path */}
          {(() => {
            const current = SAMPLE_CONTRACTS.find(
              (s) => s.id === selectedScenarioId
            );
            return current ? (
              <p className="mt-3 text-xs text-[var(--geist-muted)]">
                Expected path:{' '}
                <span className="font-mono text-[var(--geist-foreground)]">
                  {current.expectedPath}
                </span>
              </p>
            ) : null;
          })()}

          {/* Raw Contract Textarea */}
          <div className="mt-6">
            <div className="flex items-center justify-between">
              <label
                htmlFor="contract-input"
                className="text-xs font-medium text-[var(--geist-secondary)]"
              >
                Raw Vendor Contract Text
              </label>
              <span className="text-xs text-[var(--geist-muted)]">
                Editable before run
              </span>
            </div>
            <textarea
              id="contract-input"
              rows={9}
              value={rawContractText}
              onChange={(e) => setRawContractText(e.target.value)}
              className="mt-2 w-full rounded-lg border border-[var(--geist-border)] bg-[var(--geist-background)] p-4 font-mono text-xs leading-relaxed text-[var(--geist-foreground)] outline-none transition focus:border-[var(--geist-foreground)]"
            />
          </div>

          {/* Active Chaos Flag Pills */}
          {(simulatePrimaryModelFailure || simulateTransient503) && (
            <div className="mt-4 flex flex-wrap gap-2">
              {simulatePrimaryModelFailure && (
                <span className="inline-flex items-center gap-1.5 rounded-md border border-[var(--geist-warning-border)] bg-[var(--geist-warning-bg)] px-2.5 py-1 text-xs font-medium text-[var(--geist-warning)]">
                  <Sparkles className="h-3.5 w-3.5" />
                  Chaos: Primary Model Failover
                </span>
              )}
              {simulateTransient503 && (
                <span className="inline-flex items-center gap-1.5 rounded-md border border-[var(--geist-warning-border)] bg-[var(--geist-warning-bg)] px-2.5 py-1 text-xs font-medium text-[var(--geist-warning)]">
                  <RefreshCw className="h-3.5 w-3.5" />
                  Chaos: GCP 503 Retry (2x)
                </span>
              )}
            </div>
          )}

          {submitError && (
            <div className="mt-4 flex items-center gap-2 rounded-lg border border-[var(--geist-error-border)] bg-[var(--geist-error-bg)] px-4 py-3 text-xs text-[var(--geist-error)]">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>{submitError}</span>
            </div>
          )}

          <div className="mt-6 flex items-center justify-end">
            <button
              type="button"
              onClick={handleStartReview}
              disabled={isStarting || rawContractText.trim().length < 20}
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[var(--geist-foreground)] px-5 py-2.5 text-sm font-medium text-[var(--geist-background)] shadow-[var(--geist-shadow-sm)] transition hover:opacity-85 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--geist-success)] disabled:cursor-not-allowed disabled:opacity-40 sm:w-auto"
            >
              {isStarting ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Play className="h-3.5 w-3.5 fill-current" />
              )}
              {isStarting ? 'Starting Durable Workflow...' : 'Run Contract Review'}
            </button>
          </div>
        </section>

        {/* Section 2: Live Durable Workflow Execution & Reconciliation */}
        <section className="space-y-6">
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
                    className={`flex shrink-0 items-center gap-2 rounded-lg border px-3 py-2 text-xs transition ${
                      isSelected
                        ? 'border-[var(--geist-foreground)] bg-[var(--geist-surface)] text-[var(--geist-foreground)]'
                        : 'border-[var(--geist-border)] bg-[var(--geist-background)] text-[var(--geist-muted)] hover:border-[var(--geist-border-strong)] hover:text-[var(--geist-foreground)]'
                    }`}
                  >
                    <span className="max-w-[180px] truncate font-medium">
                      {run.scenarioTitle}
                    </span>
                    <span
                      className={`rounded-md border px-1.5 py-0.5 font-mono text-[10px] font-medium ${getRunStatusBadge(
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
            <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-[var(--geist-border)] bg-[var(--geist-surface)] px-6 py-12 text-center">
              <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-[var(--geist-border)] bg-[var(--geist-surface-elevated)] text-[var(--geist-foreground)] shadow-[var(--geist-shadow-sm)]">
                <Play className="h-4 w-4" />
              </div>
              <h2 className="mt-4 text-base font-semibold text-[var(--geist-foreground)]">
                Ready for Durable Contract Reconciliation
              </h2>
              <p className="mt-2 max-w-md text-sm leading-relaxed text-[var(--geist-muted)]">
                Choose a vendor scenario above and click{' '}
                <strong className="font-medium text-[var(--geist-foreground)]">
                  Run Contract Review
                </strong>{' '}
                to execute AI Gateway extraction, resilient GCP Cloud Run
                pricing lookup, and durable Human-in-the-Loop approval.
              </p>
            </div>
          ) : (
            <div className="space-y-6">
              {/* Active Run Header & 5-Stage Durable Step Timeline */}
              <div className="rounded-lg border border-[var(--geist-border)] bg-[var(--geist-surface-elevated)] p-6 shadow-[var(--geist-shadow-sm)]">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <div className="flex flex-wrap items-center gap-2.5">
                      <h2 className="text-lg font-semibold text-[var(--geist-foreground)]">
                        {activeRun.scenarioTitle}
                      </h2>
                      <span
                        className={`rounded-md border px-2 py-0.5 font-mono text-xs font-medium ${getRunStatusBadge(
                          activeRun.status
                        )}`}
                      >
                        {activeRun.status}
                      </span>
                    </div>
                    <p className="mt-1.5 font-mono text-xs text-[var(--geist-muted)]">
                      Run ID: {activeRun.runId}
                      {activeRun.extractedContract
                        ? ` · Contract: ${activeRun.extractedContract.contractId}`
                        : ''}
                    </p>
                  </div>

                  {/* AI Gateway Telemetry Pill */}
                  {activeRun.aiTelemetry && (
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center gap-1.5 rounded-md border border-[var(--geist-border)] bg-[var(--geist-surface)] px-2.5 py-1 font-mono text-xs text-[var(--geist-foreground)]">
                        <Cpu className="h-3.5 w-3.5 text-[var(--geist-success)]" />
                        {activeRun.aiTelemetry.servedModel}
                      </span>
                      {activeRun.aiTelemetry.fallbackTriggered && (
                        <span className="rounded-md border border-[var(--geist-warning-border)] bg-[var(--geist-warning-bg)] px-2 py-1 text-xs font-medium text-[var(--geist-warning)]">
                          AI Gateway Failover
                        </span>
                      )}
                      {typeof activeRun.aiTelemetry.totalTokens === 'number' && (
                        <span className="rounded-md border border-[var(--geist-border)] bg-[var(--geist-background)] px-2 py-1 font-mono text-xs text-[var(--geist-muted)]">
                          {activeRun.aiTelemetry.totalTokens} tok ·{' '}
                          {activeRun.aiTelemetry.latencyMs}ms
                        </span>
                      )}
                    </div>
                  )}
                </div>

                {/* Error Banner (Strict Fail-Fast) */}
                {activeRun.status === 'FAILED' && activeRun.errorMessage && (
                  <div className="mt-4 flex items-start gap-3 rounded-lg border border-[var(--geist-error-border)] bg-[var(--geist-error-bg)] p-4 text-xs text-[var(--geist-error)]">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                    <div>
                      <p className="font-semibold">Workflow Failed Fast</p>
                      <p className="mt-1 leading-relaxed opacity-90">
                        {activeRun.errorMessage}
                      </p>
                    </div>
                  </div>
                )}

                {/* 5-Stage Durable Step Timeline */}
                <ol className="mt-6 space-y-2.5">
                  {activeRun.steps.map((step, index) => (
                    <li
                      key={step.id}
                      className={`flex items-start justify-between gap-4 rounded-lg border px-4 py-3 text-sm ${
                        step.status === 'waiting_hitl' ||
                        step.status === 'retrying'
                          ? 'border-[var(--geist-warning-border)] bg-[var(--geist-warning-bg)]'
                          : step.status === 'failed'
                            ? 'border-[var(--geist-error-border)] bg-[var(--geist-error-bg)]'
                            : 'border-[var(--geist-border)] bg-[var(--geist-surface)]'
                      }`}
                    >
                      <div className="flex items-start gap-3">
                        <div className="mt-0.5 shrink-0">
                          {getStepIcon(step.status)}
                        </div>
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-medium text-[var(--geist-foreground)]">
                              {index + 1}. {step.label}
                            </span>
                            {step.attempts > 1 && (
                              <span className="rounded-md border border-[var(--geist-warning-border)] bg-[var(--geist-background)] px-2 py-0.5 font-mono text-[11px] font-medium text-[var(--geist-warning)]">
                                Attempt {step.attempts}
                              </span>
                            )}
                          </div>
                          {step.detail && (
                            <p className="mt-1 text-xs leading-relaxed text-[var(--geist-muted)]">
                              {step.detail}
                            </p>
                          )}
                        </div>
                      </div>

                      {typeof step.durationMs === 'number' && (
                        <span className="shrink-0 font-mono text-xs text-[var(--geist-muted)]">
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
                <div className="rounded-lg border border-[var(--geist-border)] bg-[var(--geist-surface-elevated)] p-6 shadow-[var(--geist-shadow-sm)]">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h3 className="text-base font-semibold text-[var(--geist-foreground)]">
                        Line-Item Pricing Reconciliation
                      </h3>
                      <p className="mt-1 text-xs text-[var(--geist-muted)]">
                        {activeRun.extractedContract?.vendorName} ·{' '}
                        {activeRun.extractedContract?.slaSummary}
                      </p>
                    </div>
                    <span
                      className={`rounded-md border px-2.5 py-1 font-mono text-xs font-medium ${
                        activeRun.discrepancyReport.policyOutcome ===
                        'AUTO_APPROVED'
                          ? 'border-[var(--geist-success-border)] bg-[var(--geist-success-bg)] text-[var(--geist-success)]'
                          : 'border-[var(--geist-warning-border)] bg-[var(--geist-warning-bg)] text-[var(--geist-warning)]'
                      }`}
                    >
                      {activeRun.discrepancyReport.policyOutcome}
                    </span>
                  </div>

                  <div className="mt-4 overflow-x-auto">
                    <table className="w-full border-collapse text-left text-sm">
                      <thead>
                        <tr className="border-b border-[var(--geist-border)] text-xs text-[var(--geist-muted)]">
                          <th className="py-2.5 pr-4 font-medium">SKU</th>
                          <th className="py-2.5 pr-4 font-medium">Qty</th>
                          <th className="py-2.5 pr-4 text-right font-medium">
                            Contract
                          </th>
                          <th className="py-2.5 pr-4 text-right font-medium">
                            GCP Master
                          </th>
                          <th className="py-2.5 pr-4 text-right font-medium">
                            Variance
                          </th>
                          <th className="py-2.5 text-right font-medium">
                            Policy
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--geist-border)]">
                        {activeRun.discrepancyReport.items.map((item) => (
                          <tr
                            key={item.sku}
                            className="text-[var(--geist-foreground)]"
                          >
                            <td className="py-3 pr-4">
                              <div className="font-mono text-xs font-semibold text-[var(--geist-success)]">
                                {item.sku}
                              </div>
                              <div className="mt-0.5 max-w-[240px] truncate text-xs text-[var(--geist-muted)]">
                                {item.description}
                              </div>
                            </td>
                            <td className="py-3 pr-4 font-mono text-xs text-[var(--geist-muted)]">
                              {item.quantity} {item.uom}
                            </td>
                            <td className="py-3 pr-4 text-right font-mono text-xs">
                              ${item.contractUnitPrice.toFixed(2)}
                            </td>
                            <td className="py-3 pr-4 text-right font-mono text-xs text-[var(--geist-muted)]">
                              {item.catalogUnitPrice !== null
                                ? `$${item.catalogUnitPrice.toFixed(2)}`
                                : 'NOT FOUND'}
                            </td>
                            <td className="py-3 pr-4 text-right font-mono text-xs">
                              {item.variancePct !== null ? (
                                <span
                                  className={
                                    Math.abs(item.variancePct) > 5
                                      ? 'font-semibold text-[var(--geist-warning)]'
                                      : 'text-[var(--geist-success)]'
                                  }
                                >
                                  {item.variancePct > 0 ? '+' : ''}
                                  {item.variancePct.toFixed(2)}%
                                </span>
                              ) : (
                                <span className="font-semibold text-[var(--geist-error)]">
                                  N/A
                                </span>
                              )}
                            </td>
                            <td className="py-3 text-right">
                              <span
                                className={`inline-flex rounded-md border px-2 py-0.5 font-mono text-[11px] font-medium ${
                                  item.status === 'WITHIN_POLICY'
                                    ? 'border-[var(--geist-success-border)] bg-[var(--geist-success-bg)] text-[var(--geist-success)]'
                                    : item.status === 'EXCEEDS_THRESHOLD'
                                      ? 'border-[var(--geist-warning-border)] bg-[var(--geist-warning-bg)] text-[var(--geist-warning)]'
                                      : 'border-[var(--geist-error-border)] bg-[var(--geist-error-bg)] text-[var(--geist-error)]'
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
                <div className="rounded-lg border border-[var(--geist-success-border)] bg-[var(--geist-success-bg)] p-6 shadow-[var(--geist-shadow-sm)]">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                      <Receipt className="h-4 w-4 text-[var(--geist-success)]" />
                      <h3 className="text-base font-semibold text-[var(--geist-foreground)]">
                        GCP Compliance Audit Record Committed
                      </h3>
                    </div>
                    <span className="rounded-md border border-[var(--geist-success-border)] bg-[var(--geist-background)] px-2.5 py-1 font-mono text-xs font-semibold text-[var(--geist-success)]">
                      {activeRun.auditReceipt.auditId}
                    </span>
                  </div>
                  <div className="mt-4 grid gap-4 text-sm sm:grid-cols-3">
                    <div>
                      <span className="block text-xs text-[var(--geist-muted)]">
                        Final Decision
                      </span>
                      <span className="mt-1 block font-mono font-semibold text-[var(--geist-success)]">
                        {activeRun.auditReceipt.decision}
                      </span>
                    </div>
                    <div>
                      <span className="block text-xs text-[var(--geist-muted)]">
                        Recorded Reviewer
                      </span>
                      <span className="mt-1 block text-[var(--geist-foreground)]">
                        {activeRun.auditReceipt.reviewer}
                      </span>
                    </div>
                    <div>
                      <span className="block text-xs text-[var(--geist-muted)]">
                        Contract Value
                      </span>
                      <span className="mt-1 block font-mono text-[var(--geist-foreground)]">
                        $
                        {activeRun.auditReceipt.totalContractValue.toLocaleString(
                          'en-US',
                          { minimumFractionDigits: 2 }
                        )}
                      </span>
                    </div>
                  </div>
                  <p className="mt-4 border-t border-[var(--geist-success-border)] pt-3 text-xs leading-relaxed text-[var(--geist-secondary)]">
                    Audit Note: {activeRun.auditReceipt.note}
                  </p>
                </div>
              )}
            </div>
          )}
        </section>

        {/* Section 3: Cached GCP Master Catalog Panel ('use cache' Server Component) */}
        {catalogSlot}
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
