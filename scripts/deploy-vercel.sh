#!/usr/bin/env bash
set -euo pipefail

# ContractGuard — Remote Vercel Production Deployment Script
#
# IMPORTANT: Always use remote Vercel builds (`vercel deploy --prod`), NEVER
# `--prebuilt`, so Vercel injects `VERCEL_DEPLOYMENT_ID` at build time and
# `withWorkflow()` emits the managed Vercel World queue consumer.

TEAM_SLUG="${VERCEL_TEAM_SLUG:?Set VERCEL_TEAM_SLUG (your Vercel team slug)}"
PROJECT_NAME="${VERCEL_PROJECT_NAME:-contractguard}"

echo "==> Deploying ${PROJECT_NAME} to Vercel Production (team: ${TEAM_SLUG})"
npx vercel deploy --prod --scope "${TEAM_SLUG}" --yes

echo ""
echo "==> Optional: Stage Vercel WAF edge rate limits & AI bot blocking:"
echo "  npx vercel firewall rules add \"Rate limit login\" \\"
echo "    --condition '{\"type\":\"path\",\"op\":\"eq\",\"value\":\"/api/auth/session\"}' \\"
echo "    --condition '{\"type\":\"method\",\"op\":\"eq\",\"value\":\"POST\"}' \\"
echo "    --action rate_limit --rate-limit-window 60 --rate-limit-requests 15 \\"
echo "    --rate-limit-keys ip --rate-limit-action log --yes"
echo "  npx vercel firewall managed-rulesets update ai-bots --group ai-crawlers --action deny --yes"
echo "  npx vercel firewall diff"
echo "  npx vercel firewall publish"
