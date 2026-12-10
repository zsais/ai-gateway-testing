import type { NextConfig } from 'next';
import { withWorkflow } from 'workflow/next';

// ARCH DECISION: Enable Next.js 16 Cache Components ('use cache' + PPR) alongside
// Vercel Workflow DevKit directive compilation. Because cacheComponents is enabled,
// no route segment in this application exports `runtime = 'nodejs'` or `runtime = 'edge'`.
const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
};

export default withWorkflow(nextConfig);
