'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Lock, ArrowRight, AlertTriangle, Loader2 } from 'lucide-react';
import { ThemeToggle } from '@/components/ThemeToggle';

export default function LoginPage() {
  const router = useRouter();
  const [code, setCode] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!code.trim() || submitting) return;

    setSubmitting(true);
    setError(null);

    try {
      const res = await fetch('/api/auth/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: code.trim() }),
      });

      const data = (await res.json()) as {
        authenticated?: boolean;
        error?: string;
      };

      if (!res.ok || !data.authenticated) {
        throw new Error(data.error || `Access denied (${res.status})`);
      }

      router.push('/');
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to verify code');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="relative flex min-h-screen items-center justify-center bg-[var(--geist-background)] px-4 text-[var(--geist-foreground)]">
      <div className="absolute top-4 right-4">
        <ThemeToggle />
      </div>

      <div className="w-full max-w-sm rounded-lg border border-[var(--geist-border)] bg-[var(--geist-surface-elevated)] p-6 shadow-[var(--geist-shadow-md)]">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--geist-border)] bg-[var(--geist-surface)]">
            <svg
              aria-hidden="true"
              viewBox="0 0 76 65"
              className="h-4 w-4 fill-[var(--geist-foreground)]"
            >
              <path d="M37.5274 0L75.0548 65H0L37.5274 0Z" />
            </svg>
          </div>
          <div>
            <h1 className="text-base font-semibold tracking-tight text-[var(--geist-foreground)]">
              ContractGuard
            </h1>
            <p className="text-xs text-[var(--geist-muted)]">
              Private Vercel × GCP Demo Workbench
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          <div>
            <label
              htmlFor="demo-access-code"
              className="flex items-center gap-1.5 text-xs font-medium text-[var(--geist-secondary)]"
            >
              <Lock className="h-3.5 w-3.5 text-[var(--geist-muted)]" />
              Demo Access Code
            </label>
            <input
              id="demo-access-code"
              type="password"
              autoFocus
              autoComplete="current-password"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder="Enter access code"
              className="mt-1.5 w-full rounded-lg border border-[var(--geist-border)] bg-[var(--geist-background)] px-3.5 py-2.5 font-mono text-sm text-[var(--geist-foreground)] outline-none transition placeholder:text-[var(--geist-muted)] focus:border-[var(--geist-foreground)]"
            />
          </div>

          {error && (
            <div className="flex items-center gap-2 rounded-lg border border-[var(--geist-error-border)] bg-[var(--geist-error-bg)] px-3 py-2 text-xs text-[var(--geist-error)]">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={submitting || !code.trim()}
            className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[var(--geist-foreground)] px-4 py-2.5 text-sm font-medium text-[var(--geist-background)] shadow-[var(--geist-shadow-sm)] transition hover:opacity-85 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--geist-success)] disabled:cursor-not-allowed disabled:opacity-40"
          >
            {submitting ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <ArrowRight className="h-4 w-4" />
            )}
            {submitting ? 'Verifying...' : 'Unlock Workbench'}
          </button>
        </form>
      </div>
    </div>
  );
}
