export default function HomePage() {
  return (
    <main className="min-h-screen bg-zinc-950 p-8 text-zinc-100">
      <div className="mx-auto max-w-4xl rounded-xl border border-zinc-800 bg-zinc-900/60 p-6">
        <span className="inline-flex items-center rounded-full border border-amber-500/40 bg-amber-500/10 px-2.5 py-0.5 text-xs font-medium text-amber-300">
          ContractGuard Scaffold
        </span>
        <h1 className="mt-3 text-2xl font-semibold tracking-tight">
          Enterprise Contract-Matching &amp; Approval Workbench
        </h1>
        <p className="mt-2 text-sm text-zinc-400">
          Next.js 16 with Cache Components and Vercel Workflow DevKit initialized.
        </p>
      </div>
    </main>
  );
}
