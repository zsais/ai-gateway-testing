'use client';

import { useEffect, useState } from 'react';
import {
  X,
  ShieldCheck,
  Flame,
  Cpu,
  Clock,
  Server,
  Sparkles,
  ArrowRightLeft,
} from 'lucide-react';
import type { AiGatewayTelemetry } from '@/lib/schemas';
import { CatalogRevalidateButton } from './CatalogRevalidateButton';

interface AuthTelemetryClient {
  mode: 'oidc' | 'dev';
  label: string;
  targetUrl: string;
  wifConfigured: boolean;
  serviceAccountEmail?: string;
}

interface ArchitectureDrawerProps {
  open: boolean;
  onClose: () => void;
  simulatePrimaryModelFailure: boolean;
  onTogglePrimaryModelFailure: (next: boolean) => void;
  simulateTransient503: boolean;
  onToggleTransient503: (next: boolean) => void;
  authTelemetry: AuthTelemetryClient;
  latestAiTelemetry: AiGatewayTelemetry | null;
}

export function ArchitectureDrawer({
  open,
  onClose,
  simulatePrimaryModelFailure,
  onTogglePrimaryModelFailure,
  simulateTransient503,
  onToggleTransient503,
  authTelemetry,
  latestAiTelemetry,
}: ArchitectureDrawerProps) {
  const [catalogTimestamp, setCatalogTimestamp] = useState<string>('—');

  useEffect(() => {
    if (!open) return;
    const el = document.querySelector('[data-catalog-fetched-at]');
    const ts = el?.getAttribute('data-catalog-fetched-at');
    if (ts) {
      setCatalogTimestamp(
        new Date(ts).toISOString().replace('T', ' ').slice(0, 19) + ' UTC'
      );
    }
  }, [open]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/65 backdrop-blur-xs">
      <div className="flex h-full w-full max-w-md flex-col border-l border-zinc-800 bg-zinc-950 p-5 shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-zinc-800 pb-4">
          <div>
            <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/40 bg-amber-500/10 px-2.5 py-0.5 text-[11px] font-medium text-amber-300">
              <Flame className="h-3 w-3" />
              Resilience &amp; Chaos Controls
            </span>
            <h2 className="mt-2 text-base font-semibold tracking-tight text-zinc-100">
              Architecture &amp; Resilience Drawer
            </h2>
            <p className="mt-0.5 text-xs text-zinc-400">
              Inject live AI Gateway failover, transient GCP 503 retries, and
              explicit Cache Components revalidation.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Architecture Drawer"
            className="rounded-lg border border-zinc-800 bg-zinc-900 p-1.5 text-zinc-400 transition hover:border-zinc-700 hover:text-zinc-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="mt-4 flex-1 space-y-5 overflow-y-auto pr-1">
          {/* Chaos Toggles */}
          <section className="space-y-3">
            <h3 className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
              Live Chaos Injection
            </h3>

            <label className="flex cursor-pointer items-start justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-900/70 p-3.5 transition hover:border-amber-500/40">
              <div>
                <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-100">
                  <Sparkles className="h-3.5 w-3.5 text-amber-400" />
                  Simulate Primary Model Failure
                </div>
                <p className="mt-1 text-[11px] leading-relaxed text-zinc-400">
                  Routes Step 1 to an invalid primary model string so{' '}
                  <span className="text-amber-300">Vercel AI Gateway</span>{' '}
                  automatically fails over to{' '}
                  <code className="font-mono text-zinc-300">
                    anthropic/claude-sonnet-4.5
                  </code>{' '}
                  or{' '}
                  <code className="font-mono text-zinc-300">
                    openai/gpt-5-nano
                  </code>
                  .
                </p>
              </div>
              <input
                type="checkbox"
                checked={simulatePrimaryModelFailure}
                onChange={(e) => onTogglePrimaryModelFailure(e.target.checked)}
                className="mt-1 h-4 w-4 accent-amber-500"
              />
            </label>

            <label className="flex cursor-pointer items-start justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-900/70 p-3.5 transition hover:border-amber-500/40">
              <div>
                <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-100">
                  <Server className="h-3.5 w-3.5 text-amber-400" />
                  Simulate Transient ERP 503
                </div>
                <p className="mt-1 text-[11px] leading-relaxed text-zinc-400">
                  Instructs the GCP Cloud Run stub to return HTTP{' '}
                  <code className="font-mono text-amber-300">503</code> on
                  attempts 1 &amp; 2, then{' '}
                  <code className="font-mono text-emerald-300">200 OK</code> on
                  attempt 3. Tests durable step retry without re-running LLM
                  extraction.
                </p>
              </div>
              <input
                type="checkbox"
                checked={simulateTransient503}
                onChange={(e) => onToggleTransient503(e.target.checked)}
                className="mt-1 h-4 w-4 accent-amber-500"
              />
            </label>
          </section>

          {/* Telemetry Badges */}
          <section className="space-y-2.5">
            <h3 className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
              Cross-Cloud Telemetry
            </h3>

            <div className="space-y-2 rounded-xl border border-zinc-800 bg-zinc-900/60 p-3.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-zinc-400">
                  <ShieldCheck className="h-3.5 w-3.5 text-amber-400" />
                  Auth Mode
                </span>
                <span className="rounded-full border border-amber-500/40 bg-amber-500/10 px-2.5 py-0.5 font-mono text-[11px] font-medium text-amber-300">
                  {authTelemetry.label}
                </span>
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-zinc-400">
                  <Cpu className="h-3.5 w-3.5 text-amber-400" />
                  Last AI Model Served
                </span>
                <span className="max-w-[200px] truncate font-mono text-[11px] text-zinc-200">
                  {latestAiTelemetry?.servedModel || 'No runs yet'}
                </span>
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-zinc-400">
                  <Clock className="h-3.5 w-3.5 text-amber-400" />
                  Catalog Cache Timestamp
                </span>
                <span className="font-mono text-[11px] text-amber-200">
                  {catalogTimestamp}
                </span>
              </div>

              <div className="border-t border-zinc-800/80 pt-2 text-[11px] text-zinc-500">
                GCP ERP Endpoint:{' '}
                <code className="font-mono text-zinc-300">
                  {authTelemetry.targetUrl}
                </code>
              </div>
            </div>
          </section>

          {/* Cache Bust Action */}
          <section className="space-y-2">
            <h3 className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
              On-Demand Cache Bust
            </h3>
            <CatalogRevalidateButton compact />
          </section>

          {/* Enterprise Boundary Summary */}
          <section className="rounded-xl border border-zinc-800/80 bg-zinc-900/40 p-3.5">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-200">
              <ArrowRightLeft className="h-3.5 w-3.5 text-amber-400" />
              Vercel × GCP Architectural Boundary
            </div>
            <ul className="mt-2 space-y-1.5 text-[11px] leading-relaxed text-zinc-400">
              <li>
                <strong className="text-amber-300">Vercel Layer:</strong>{' '}
                Next.js 16 App Router UI,{' '}
                <code className="font-mono">&apos;use cache&apos;</code> catalog
                acceleration, AI Gateway failover, durable Workflows + HITL
                hooks, and OIDC identity tokens.
              </li>
              <li>
                <strong className="text-zinc-200">GCP System of Record:</strong>{' '}
                Cloud Run ERP Master Pricing Catalog &amp; immutable Compliance
                Audit Ledger behind IAM / Workload Identity Federation.
              </li>
            </ul>
          </section>
        </div>
      </div>
    </div>
  );
}
