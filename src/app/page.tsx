import { Suspense } from 'react';
import { connection } from 'next/server';
import { CatalogPanel } from '@/components/CatalogPanel';
import { WorkbenchClient } from '@/components/WorkbenchClient';
import { getAuthTelemetry } from '@/lib/gcp-client';
import { getLatestAiTelemetry, listRunRecords } from '@/lib/run-store';

function CatalogSkeleton() {
  return (
    <div className="h-[620px] animate-pulse rounded-2xl border border-zinc-800 bg-zinc-900/50 p-4">
      <div className="h-4 w-44 rounded bg-zinc-800" />
      <div className="mt-3 h-12 rounded-xl bg-zinc-800/70" />
      <div className="mt-3 space-y-2">
        <div className="h-16 rounded-xl bg-zinc-800/50" />
        <div className="h-16 rounded-xl bg-zinc-800/50" />
        <div className="h-16 rounded-xl bg-zinc-800/50" />
      </div>
    </div>
  );
}

function WorkbenchSkeleton() {
  return (
    <div className="min-h-screen bg-zinc-950 p-6">
      <div className="mx-auto max-w-[1600px] animate-pulse space-y-5">
        <div className="h-14 rounded-2xl bg-zinc-900/80" />
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          <div className="h-[540px] rounded-2xl bg-zinc-900/60 lg:col-span-3" />
          <div className="h-[540px] rounded-2xl bg-zinc-900/60 lg:col-span-6" />
          <div className="h-[540px] rounded-2xl bg-zinc-900/60 lg:col-span-3" />
        </div>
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
