import { Suspense } from 'react';
import { connection } from 'next/server';
import { CatalogPanel } from '@/components/CatalogPanel';
import { WorkbenchClient } from '@/components/WorkbenchClient';
import { getAuthTelemetry } from '@/lib/gcp-client';
import { getLatestAiTelemetry, listRunRecords } from '@/lib/run-store';

function CatalogSkeleton() {
  return (
    <div className="animate-pulse rounded-lg border border-[var(--geist-border)] bg-[var(--geist-surface-elevated)] p-6">
      <div className="h-5 w-52 rounded bg-[var(--geist-surface)]" />
      <div className="mt-4 h-16 rounded-lg bg-[var(--geist-surface)]" />
      <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="h-28 rounded-lg bg-[var(--geist-surface)]" />
        <div className="h-28 rounded-lg bg-[var(--geist-surface)]" />
        <div className="h-28 rounded-lg bg-[var(--geist-surface)]" />
      </div>
    </div>
  );
}

function WorkbenchSkeleton() {
  return (
    <div className="min-h-screen bg-[var(--geist-background)]">
      <div className="h-16 border-b border-[var(--geist-border)] bg-[var(--geist-surface)]" />
      <div className="mx-auto max-w-4xl animate-pulse space-y-8 px-4 py-8 sm:px-6">
        <div className="space-y-3 border-b border-[var(--geist-border)] pb-6">
          <div className="h-8 w-80 rounded bg-[var(--geist-surface)]" />
          <div className="h-4 w-96 rounded bg-[var(--geist-surface)]" />
        </div>
        <div className="h-80 rounded-lg border border-[var(--geist-border)] bg-[var(--geist-surface)]" />
        <div className="h-52 rounded-lg border border-[var(--geist-border)] bg-[var(--geist-surface)]" />
      </div>
    </div>
  );
}

// ARCH DECISION: Dynamic run state streams inside <Suspense> at request time
// via `await connection()`, while <CatalogPanel /> is independently cached via
// Next.js 16 Cache Components ('use cache' + cacheTag).
async function DynamicWorkbenchShell() {
  await connection();
  const [runs, latestAiTelemetry] = await Promise.all([
    listRunRecords(),
    getLatestAiTelemetry(),
  ]);

  return (
    <WorkbenchClient
      initialRuns={runs}
      initialAuthTelemetry={getAuthTelemetry()}
      initialLatestAiTelemetry={latestAiTelemetry}
      catalogSlot={
        <Suspense fallback={<CatalogSkeleton />}>
          <CatalogPanel />
        </Suspense>
      }
    />
  );
}

export default function HomePage() {
  return (
    <Suspense fallback={<WorkbenchSkeleton />}>
      <DynamicWorkbenchShell />
    </Suspense>
  );
}
