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
  mode: 'oidc' | 'dev' | 'mock';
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
    <div
      className="fixed inset-0 z-50 flex justify-end bg-[var(--geist-backdrop)] backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Architecture and Resilience Drawer"
    >
      <div className="flex h-full w-full max-w-md flex-col border-l border-[var(--geist-border)] bg-[var(--geist-background)] p-6 shadow-[var(--geist-shadow-md)]">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-[var(--geist-border)] pb-4">
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-md border border-[var(--geist-border)] bg-[var(--geist-surface)] px-2 py-0.5 text-xs font-medium text-[var(--geist-muted)]">
              <Flame className="h-3 w-3 text-[var(--geist-success)]" />
              Resilience &amp; Chaos Controls
            </span>
            <h2 className="mt-2.5 text-lg font-semibold text-[var(--geist-foreground)]">
              Architecture &amp; Resilience
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-[var(--geist-muted)]">
              Inject live AI Gateway failover, transient GCP 503 retries, and
              explicit Cache Components revalidation.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Architecture Drawer"
            className="rounded-lg border border-[var(--geist-border)] bg-[var(--geist-surface-elevated)] p-2 text-[var(--geist-muted)] transition hover:border-[var(--geist-border-strong)] hover:text-[var(--geist-foreground)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="mt-6 flex-1 space-y-6 overflow-y-auto pr-1">
          {/* Chaos Toggles */}
          <section className="space-y-3">
            <h3 className="text-xs font-semibold text-[var(--geist-foreground)]">
              Live Chaos Injection
            </h3>

            <label className="flex cursor-pointer items-start justify-between gap-4 rounded-lg border border-[var(--geist-border)] bg-[var(--geist-surface)] p-4 transition hover:border-[var(--geist-border-strong)]">
              <div>
                <div className="flex items-center gap-1.5 text-sm font-medium text-[var(--geist-foreground)]">
                  <Sparkles className="h-3.5 w-3.5 text-[var(--geist-success)]" />
                  Simulate Primary Model Failure
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-[var(--geist-muted)]">
                  Routes Step 1 to an invalid primary model string so{' '}
                  <span className="font-medium text-[var(--geist-foreground)]">
                    Vercel AI Gateway
                  </span>{' '}
                  automatically fails over to{' '}
                  <code className="font-mono text-[var(--geist-foreground)]">
                    anthropic/claude-sonnet-4.5
                  </code>{' '}
                  or{' '}
                  <code className="font-mono text-[var(--geist-foreground)]">
                    openai/gpt-5-nano
                  </code>
                  .
                </p>
              </div>
              <input
                type="checkbox"
                checked={simulatePrimaryModelFailure}
                onChange={(e) => onTogglePrimaryModelFailure(e.target.checked)}
                className="mt-1 h-4 w-4 accent-[var(--geist-success)]"
              />
            </label>

            <label className="flex cursor-pointer items-start justify-between gap-4 rounded-lg border border-[var(--geist-border)] bg-[var(--geist-surface)] p-4 transition hover:border-[var(--geist-border-strong)]">
              <div>
                <div className="flex items-center gap-1.5 text-sm font-medium text-[var(--geist-foreground)]">
                  <Server className="h-3.5 w-3.5 text-[var(--geist-success)]" />
                  Simulate Transient ERP 503
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-[var(--geist-muted)]">
                  Instructs the GCP Cloud Run stub to return HTTP{' '}
                  <code className="font-mono text-[var(--geist-warning)]">
                    503
                  </code>{' '}
                  on attempts 1 &amp; 2, then{' '}
                  <code className="font-mono text-[var(--geist-success)]">
                    200 OK
                  </code>{' '}
                  on attempt 3. Tests durable step retry without re-running LLM
                  extraction.
                </p>
              </div>
              <input
                type="checkbox"
                checked={simulateTransient503}
                onChange={(e) => onToggleTransient503(e.target.checked)}
                className="mt-1 h-4 w-4 accent-[var(--geist-success)]"
              />
            </label>
          </section>

          {/* Telemetry Badges */}
          <section className="space-y-3">
            <h3 className="text-xs font-semibold text-[var(--geist-foreground)]">
              Cross-Cloud Telemetry
            </h3>

            <div className="space-y-3 rounded-lg border border-[var(--geist-border)] bg-[var(--geist-surface)] p-4 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-[var(--geist-muted)]">
                  <ShieldCheck className="h-3.5 w-3.5 text-[var(--geist-success)]" />
                  Auth Mode
                </span>
                <span className="rounded-md border border-[var(--geist-border)] bg-[var(--geist-surface-elevated)] px-2 py-0.5 font-mono text-xs font-medium text-[var(--geist-foreground)]">
                  {authTelemetry.label}
                </span>
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-[var(--geist-muted)]">
                  <Cpu className="h-3.5 w-3.5 text-[var(--geist-success)]" />
                  Last AI Model Served
                </span>
                <span className="max-w-[200px] truncate font-mono text-xs text-[var(--geist-foreground)]">
                  {latestAiTelemetry?.servedModel || 'No runs yet'}
                </span>
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-[var(--geist-muted)]">
                  <Clock className="h-3.5 w-3.5 text-[var(--geist-success)]" />
                  Catalog Cache Timestamp
                </span>
                <span className="font-mono text-xs text-[var(--geist-foreground)]">
                  {catalogTimestamp}
                </span>
              </div>

              <div className="border-t border-[var(--geist-border)] pt-3 text-xs text-[var(--geist-muted)]">
                GCP ERP Endpoint:{' '}
                <code className="break-all font-mono text-[var(--geist-foreground)]">
                  {authTelemetry.targetUrl}
                </code>
              </div>
            </div>
          </section>

          {/* Cache Bust Action */}
          <section className="space-y-3">
            <h3 className="text-xs font-semibold text-[var(--geist-foreground)]">
              On-Demand Cache Bust
            </h3>
            <CatalogRevalidateButton compact />
          </section>

          {/* Enterprise Boundary Summary */}
          <section className="rounded-lg border border-[var(--geist-border)] bg-[var(--geist-surface)] p-4">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--geist-foreground)]">
              <ArrowRightLeft className="h-3.5 w-3.5 text-[var(--geist-success)]" />
              Vercel × GCP Architectural Boundary
            </div>
            <ul className="mt-2.5 space-y-2 text-xs leading-relaxed text-[var(--geist-muted)]">
              <li>
                <strong className="font-medium text-[var(--geist-foreground)]">
                  Vercel Layer:
                </strong>{' '}
                Next.js 16 App Router UI,{' '}
                <code className="font-mono text-[var(--geist-foreground)]">
                  &apos;use cache&apos;
                </code>{' '}
                catalog acceleration, AI Gateway failover, durable Workflows +
                HITL hooks, and OIDC identity tokens.
              </li>
              <li>
                <strong className="font-medium text-[var(--geist-foreground)]">
                  GCP System of Record:
                </strong>{' '}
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
