'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { RefreshCw, CheckCircle2, AlertTriangle } from 'lucide-react';

interface CatalogRevalidateButtonProps {
  compact?: boolean;
}

export function CatalogRevalidateButton({
  compact = false,
}: CatalogRevalidateButtonProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [isCalling, setIsCalling] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleRevalidate() {
    setIsCalling(true);
    setError(null);
    setFeedback(null);

    try {
      const res = await fetch('/api/revalidate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          simulateErpMutation: true,
        }),
      });

      const data = (await res.json()) as {
        revalidated?: boolean;
        error?: string;
        erpUpdate?: { catalogVersion?: number; adjustedSku?: string };
      };

      if (!res.ok || !data.revalidated) {
        throw new Error(data.error || `Revalidation failed (${res.status})`);
      }

      const verLabel = data.erpUpdate?.catalogVersion
        ? `v${data.erpUpdate.catalogVersion}`
        : 'refreshed';
      setFeedback(`Cache busted (${verLabel})`);

      startTransition(() => {
        router.refresh();
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Revalidation failed');
    } finally {
      setIsCalling(false);
    }
  }

  const busy = isCalling || isPending;

  return (
    <div className="space-y-2">
      <button
        type="button"
        onClick={handleRevalidate}
        disabled={busy}
        className={`inline-flex w-full items-center justify-center gap-2 rounded-lg border border-[var(--geist-border)] bg-[var(--geist-surface-elevated)] font-medium text-[var(--geist-foreground)] shadow-[var(--geist-shadow-sm)] transition hover:border-[var(--geist-foreground)] hover:bg-[var(--geist-surface-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--geist-success)] disabled:cursor-not-allowed disabled:opacity-50 ${
          compact ? 'px-4 py-2 text-xs' : 'px-4 py-2.5 text-sm'
        }`}
      >
        <RefreshCw className={`h-3.5 w-3.5 ${busy ? 'animate-spin' : ''}`} />
        {busy
          ? 'Mutating GCP & Revalidating...'
          : 'Simulate ERP Catalog Update & Revalidate'}
      </button>

      {feedback && (
        <p className="flex items-center gap-1.5 text-xs text-[var(--geist-success)]">
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
          <span>
            {feedback} — Next.js served fresh{' '}
            <code className="font-mono">&apos;use cache&apos;</code> snapshot
          </span>
        </p>
      )}
      {error && (
        <p className="flex items-center gap-1.5 text-xs text-[var(--geist-error)]">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
          <span>{error}</span>
        </p>
      )}
    </div>
  );
}
