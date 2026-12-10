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
          demoTrigger: true,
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
    <div className="space-y-1.5">
      <button
        type="button"
        onClick={handleRevalidate}
        disabled={busy}
        className={`inline-flex w-full items-center justify-center gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 font-medium text-amber-300 transition hover:border-amber-400/70 hover:bg-amber-500/20 disabled:cursor-not-allowed disabled:opacity-60 ${
          compact ? 'px-3 py-1.5 text-xs' : 'px-3.5 py-2 text-xs'
        }`}
      >
        <RefreshCw className={`h-3.5 w-3.5 ${busy ? 'animate-spin' : ''}`} />
        {busy
          ? 'Mutating GCP & Revalidating...'
          : 'Simulate ERP Catalog Update & Revalidate'}
      </button>

      {feedback && (
        <p className="flex items-center gap-1.5 text-[11px] text-amber-300/90">
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
          <span>{feedback} — Next.js served fresh &apos;use cache&apos; snapshot</span>
        </p>
      )}
      {error && (
        <p className="flex items-center gap-1.5 text-[11px] text-rose-400">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
          <span>{error}</span>
        </p>
      )}
    </div>
  );
}
