# ContractGuard — Enterprise Contract-Matching & Approval Workbench

ContractGuard is a sample application for testing connectivity and integration patterns between **Vercel** and **Google Cloud Platform (GCP)** — covering keyless OIDC Workload Identity Federation, durable workflows, AI Gateway failover, and cross-cloud caching.

---

## Architecture Overview

```mermaid
flowchart LR
  subgraph Vercel["Vercel Platform (Next.js 16 · Workflows · AI Gateway)"]
    UI["Analyst Workbench UI\n(App Router + Suspense)"]
    CACHE["CatalogPanel.tsx\n('use cache' + cacheTag('erp-catalog'))"]
    START["POST /api/contracts\nstart(contractReviewWorkflow)"]
    RESUME["POST /api/reviews/[runId]/decision\nresumeHook(token, payload)"]
    REVAL["POST /api/revalidate\nrevalidateTag('erp-catalog', 'max')"]
    WF["contractReviewWorkflow\n('use workflow' + createHook)"]
    STEPS["Workflow Steps ('use step')\n1. extractContractStep\n2. fetchErpPricingStep\n3. evaluateDiscrepanciesStep\n5. commitAuditRecordStep"]
    GW["Vercel AI Gateway\nPrimary: google/gemini-3.8-flash\nFallbacks: anthropic/claude-sonnet-4.5, openai/gpt-5-nano"]
    OIDC["gcp-client.ts\nVercel OIDC JWT -> GCP STS WIF\n(or X-Demo-Boundary-Key in dev)"]
  end

  subgraph GCP["Google Cloud Platform (Cloud Run Boundary)"]
    ERP["/gcp-erp-service (Hono + Docker)\nGET /catalog\nPOST /catalog/match\nPOST /catalog/simulate-update\nPOST /audit"]
  end

  UI --> START
  UI --> RESUME
  UI --> REVAL
  UI --> CACHE
  START --> WF
  RESUME -. "Resumes suspended hook (0 CPU)" .-> WF
  REVAL -. "Invalidates tag" .-> CACHE
  WF --> STEPS
  STEPS --> GW
  STEPS --> OIDC
  CACHE --> OIDC
  OIDC ===|"HTTPS + Cloud Run OIDC ID Token\n(Zero Static Keys)"| ERP
```

---

## Architectural Boundary Rationale

| Layer | Hosted On | Responsibilities | Why It Lives Here |
| :--- | :--- | :--- | :--- |
| **Master Pricing Catalog & Compliance Audit Ledger** (`/gcp-erp-service`) | **Google Cloud Run (GCP)** | Authoritative SKU pricing, variance matching endpoint, immutable compliance audit log. | Keeps regulated ERP data and existing IAM boundaries inside GCP — no data migration required. |
| **Workbench UI, Edge Caching, Durable Agent Orchestration & AI Routing** (`/src`) | **Vercel (Next.js 16)** | Analyst UI, explicit `'use cache'` catalog acceleration, multi-provider AI Gateway failover, durable HITL workflows, keyless OIDC identity. | Eliminates serverless timeouts, retries transient ERP failures durably, suspends human approvals at zero CPU cost, and accelerates cross-cloud reads. |

---

## Vercel & GCP Patterns Covered

1. **Next.js 16 Cache Components (`'use cache'`, `cacheLife`, `cacheTag`, `revalidateTag`)**
   - `next.config.ts` enables `cacheComponents: true` wrapped with `withWorkflow(nextConfig)`.
   - `src/components/CatalogPanel.tsx` caches the cross-cloud GCP catalog read for hours (`cacheLife('hours')`, `cacheTag('erp-catalog')`) and renders a live `fetchedAt` timestamp alongside dynamically streamed workflow runs.
   - `POST /api/revalidate` calls `revalidateTag('erp-catalog', 'max')` to refresh cached catalog data immediately without redeploying.
2. **Durable Workflows & Human-in-the-Loop (`workflow`)**
   - `src/workflows/contract-review/index.ts` (`'use workflow'`) is cleanly separated from `src/workflows/contract-review/steps.ts` (`'use step'`).
   - Transient GCP HTTP `503` responses trigger automatic durable step retries (`RetryableError` + `getStepMetadata().attempt`) without re-running Step 1's LLM extraction.
   - Contracts exceeding the `±5%` variance policy or containing unlisted SKUs suspend durably via `createHook({ token: 'review:<contractId>:<runKey>' })` at zero active CPU cost until an analyst approves or rejects via `POST /api/reviews/[runId]/decision` (`resumeHook()`).
3. **Vercel AI SDK + AI Gateway Failover (`ai` + `zod`)**
   - `extractContractStep` uses `generateText` + `Output.object({ schema: ExtractedContractSchema })` routed through Vercel AI Gateway (`providerOptions.gateway.models`).
   - Fails fast with `FatalError` if neither `AI_GATEWAY_API_KEY` nor `VERCEL_OIDC_TOKEN` is configured.
   - Toggling **Simulate Primary Model Failure** in the Architecture & Resilience drawer intentionally routes to an invalid primary model so AI Gateway fails over to `anthropic/claude-sonnet-4.5` or `openai/gpt-5-nano`.
4. **Keyless Cross-Cloud Authentication (`@vercel/oidc` + `google-auth-library`)**
   - `src/lib/gcp-client.ts` exchanges `await getVercelOidcToken()` (invoked per-request, never at module top-level) via `ExternalAccountClient` + `Impersonated.fetchIdToken(GCP_ERP_BASE_URL)` to mint a Google-signed Cloud Run OIDC ID token in `GCP_AUTH_MODE=oidc`, with a zero-friction `X-Demo-Boundary-Key` fallback in `GCP_AUTH_MODE=dev`.

---

## Local Quickstart

### 1. Install Dependencies
```bash
npm install
npm --prefix gcp-erp-service install
```

### 2. Configure Environment Variables
```bash
cp .env.example .env.local
```
Set `AI_GATEWAY_API_KEY` in `.env.local` (required for live AI Gateway contract extraction). All local GCP boundary variables default cleanly to `http://localhost:8080` and `GCP_AUTH_MODE=dev`.

### 3. Run Both Services Locally
```bash
npm run dev:all
```
- **Next.js 16 Analyst Workbench:** `http://localhost:3000`
- **GCP Cloud Run ERP Stub:** `http://localhost:8080`

### 4. Sample Test Scenarios
1. **MedCore Supplies — Q1 Renewal (Clean Match):** All SKUs within 2% → `AUTO_APPROVED` end-to-end → writes audit receipt to GCP.
2. **Apex Logistics — Freight Addendum (Pricing Variance):** Two SKUs exceed 5% (`+14.2%`, `+9.8%`) → durably pauses at `AWAITING_HUMAN_REVIEW` → click **Approve Exception** or **Reject Contract** to trigger `resumeHook()`.
3. **Vanguard Pharma — Cold Chain (Resilience / Chaos Test):** Triggers 2× simulated GCP `503` retries (recovers automatically on attempt 3) + flags variance & unknown SKU → pauses for HITL review.
4. **Architecture & Resilience Drawer:** Toggle **Simulate Primary Model Failure** to observe AI Gateway failover, or click **Simulate ERP Catalog Update & Revalidate** to watch `CatalogPanel`'s `fetchedAt` timestamp and `catalogVersion` refresh on demand.

---

## Production Deployment Guide (Hardened)

### 1. Deploy `/gcp-erp-service` & Configure Workload Identity Federation
Run the idempotent provisioning script against your GCP project:
```bash
GCP_PROJECT_ID=<your-gcp-project-id> VERCEL_TEAM_SLUG=<your-vercel-team> bash scripts/setup-gcp-wif.sh
```
This deploys `contractguard-erp` to Cloud Run (`--no-allow-unauthenticated`, non-root multi-stage container, in-container Google OIDC ID token verification, `--max-instances=1`) with a zero-role runtime SA, a dedicated `roles/run.invoker` SA, and a Workload Identity Provider locked via CEL to `owner:<your-vercel-team>:project:contractguard:environment:production`.

### 2. Deploy to Vercel
Ensure **Automatically expose System Environment Variables** (exposing `VERCEL_DEPLOYMENT_ID` for Vercel Workflows) and **Vercel OIDC Token (Team Issuer)** are enabled in Vercel Project Settings, set the required production environment variables (`DEMO_ACCESS_CODE`, `REVALIDATE_SECRET`, `GCP_ERP_BASE_URL`, `GCP_AUTH_MODE=oidc`, `GCP_PROJECT_NUMBER`, `GCP_WIF_POOL_ID`, `GCP_WIF_PROVIDER_ID`, `GCP_SERVICE_ACCOUNT_EMAIL`), and deploy via remote build (never `--prebuilt`):

```bash
VERCEL_TEAM_SLUG=<your-vercel-team> bash scripts/deploy-vercel.sh
```
