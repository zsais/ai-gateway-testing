#!/usr/bin/env bash
set -euo pipefail

# ContractGuard — Idempotent GCP Cloud Run & Vercel OIDC Workload Identity Federation Setup
#
# Provisions:
# 1. Zero-role Cloud Run runtime service account (cg-erp-runtime)
# 2. Least-privilege Vercel invoker service account (cg-vercel-invoker)
# 3. Private Cloud Run service (contractguard-erp, --no-allow-unauthenticated, max-instances=1)
# 4. Workload Identity Pool & OIDC Provider locked via CEL to:
#    owner:<team>:project:<project>:environment:production

PROJECT_ID="${GCP_PROJECT_ID:?Set GCP_PROJECT_ID (e.g. my-gcp-project-id)}"
REGION="${GCP_REGION:-us-east4}"
VERCEL_TEAM_SLUG="${VERCEL_TEAM_SLUG:?Set VERCEL_TEAM_SLUG (your Vercel team slug)}"
VERCEL_PROJECT_NAME="${VERCEL_PROJECT_NAME:-contractguard}"
SERVICE_NAME="${GCP_SERVICE_NAME:-contractguard-erp}"
WIF_POOL_ID="${GCP_WIF_POOL_ID:-vercel-pool}"
WIF_PROVIDER_ID="${GCP_WIF_PROVIDER_ID:-vercel-prod}"

RUNTIME_SA_NAME="cg-erp-runtime"
INVOKER_SA_NAME="cg-vercel-invoker"
RUNTIME_SA_EMAIL="${RUNTIME_SA_NAME}@${PROJECT_ID}.iam.gserviceaccount.com"
INVOKER_SA_EMAIL="${INVOKER_SA_NAME}@${PROJECT_ID}.iam.gserviceaccount.com"
VERCEL_SUBJECT="owner:${VERCEL_TEAM_SLUG}:project:${VERCEL_PROJECT_NAME}:environment:production"

PROJECT_NUMBER="$(gcloud projects describe "${PROJECT_ID}" --format='value(projectNumber)' --quiet)"
echo "==> Project: ${PROJECT_ID} (number: ${PROJECT_NUMBER}), Region: ${REGION}"

echo "==> Enabling required GCP APIs..."
gcloud services enable \
  run.googleapis.com \
  iam.googleapis.com \
  iamcredentials.googleapis.com \
  sts.googleapis.com \
  cloudbuild.googleapis.com \
  artifactregistry.googleapis.com \
  --project="${PROJECT_ID}" --quiet

echo "==> Creating least-privilege service accounts..."
gcloud iam service-accounts describe "${RUNTIME_SA_EMAIL}" --project="${PROJECT_ID}" --quiet >/dev/null 2>&1 || \
  gcloud iam service-accounts create "${RUNTIME_SA_NAME}" \
    --display-name="ContractGuard ERP Cloud Run Runtime (Zero Roles)" \
    --project="${PROJECT_ID}" --quiet

gcloud iam service-accounts describe "${INVOKER_SA_EMAIL}" --project="${PROJECT_ID}" --quiet >/dev/null 2>&1 || \
  gcloud iam service-accounts create "${INVOKER_SA_NAME}" \
    --display-name="ContractGuard Vercel OIDC Cloud Run Invoker" \
    --project="${PROJECT_ID}" --quiet

echo "==> Deploying ${SERVICE_NAME} to Cloud Run (--no-allow-unauthenticated)..."
gcloud run deploy "${SERVICE_NAME}" \
  --source=./gcp-erp-service \
  --project="${PROJECT_ID}" \
  --region="${REGION}" \
  --service-account="${RUNTIME_SA_EMAIL}" \
  --no-allow-unauthenticated \
  --ingress=all \
  --max-instances=1 \
  --min-instances=0 \
  --set-env-vars="NODE_ENV=production,ALLOWED_INVOKER_SA_EMAIL=${INVOKER_SA_EMAIL}" \
  --quiet

SERVICE_URL="$(gcloud run services describe "${SERVICE_NAME}" --project="${PROJECT_ID}" --region="${REGION}" --format='value(status.url)' --quiet)"
DETERMINISTIC_URL="https://${SERVICE_NAME}-${PROJECT_NUMBER}.${REGION}.run.app"
if [[ "${SERVICE_URL}" == "${DETERMINISTIC_URL}" ]]; then
  EXPECTED_AUDIENCE_VALUE="${SERVICE_URL}"
else
  EXPECTED_AUDIENCE_VALUE="${DETERMINISTIC_URL};${SERVICE_URL}"
fi
echo "==> Cloud Run Service URLs: ${DETERMINISTIC_URL} | ${SERVICE_URL}"

echo "==> Pinning in-container EXPECTED_AUDIENCE to ${EXPECTED_AUDIENCE_VALUE}..."
gcloud run services update "${SERVICE_NAME}" \
  --project="${PROJECT_ID}" \
  --region="${REGION}" \
  --update-env-vars="EXPECTED_AUDIENCE=${EXPECTED_AUDIENCE_VALUE}" \
  --quiet

echo "==> Granting roles/run.invoker exclusively to ${INVOKER_SA_EMAIL}..."
gcloud run services add-iam-policy-binding "${SERVICE_NAME}" \
  --project="${PROJECT_ID}" \
  --region="${REGION}" \
  --member="serviceAccount:${INVOKER_SA_EMAIL}" \
  --role="roles/run.invoker" \
  --quiet

echo "==> Creating Workload Identity Pool & Team-Scoped OIDC Provider..."
gcloud iam workload-identity-pools describe "${WIF_POOL_ID}" --location=global --project="${PROJECT_ID}" --quiet >/dev/null 2>&1 || \
  gcloud iam workload-identity-pools create "${WIF_POOL_ID}" \
    --location=global \
    --display-name="Vercel OIDC Pool" \
    --project="${PROJECT_ID}" --quiet

gcloud iam workload-identity-pools providers describe "${WIF_PROVIDER_ID}" \
  --location=global --workload-identity-pool="${WIF_POOL_ID}" --project="${PROJECT_ID}" --quiet >/dev/null 2>&1 || \
  gcloud iam workload-identity-pools providers create-oidc "${WIF_PROVIDER_ID}" \
    --location=global \
    --workload-identity-pool="${WIF_POOL_ID}" \
    --display-name="Vercel ${VERCEL_TEAM_SLUG} Prod" \
    --issuer-uri="https://oidc.vercel.com/${VERCEL_TEAM_SLUG}" \
    --allowed-audiences="https://vercel.com/${VERCEL_TEAM_SLUG}" \
    --attribute-mapping="google.subject=assertion.sub" \
    --attribute-condition="assertion.sub == '${VERCEL_SUBJECT}'" \
    --project="${PROJECT_ID}" --quiet

WIF_PRINCIPAL="principal://iam.googleapis.com/projects/${PROJECT_NUMBER}/locations/global/workloadIdentityPools/${WIF_POOL_ID}/subject/${VERCEL_SUBJECT}"

echo "==> Binding roles/iam.serviceAccountTokenCreator & roles/iam.workloadIdentityUser to ${VERCEL_SUBJECT}..."
gcloud iam service-accounts add-iam-policy-binding "${INVOKER_SA_EMAIL}" \
  --project="${PROJECT_ID}" \
  --member="${WIF_PRINCIPAL}" \
  --role="roles/iam.serviceAccountTokenCreator" \
  --quiet

gcloud iam service-accounts add-iam-policy-binding "${INVOKER_SA_EMAIL}" \
  --project="${PROJECT_ID}" \
  --member="${WIF_PRINCIPAL}" \
  --role="roles/iam.workloadIdentityUser" \
  --quiet

echo ""
echo "==> Done! Configure these values in your Vercel project (${VERCEL_PROJECT_NAME}):"
echo "  GCP_ERP_BASE_URL=${DETERMINISTIC_URL}"
echo "  GCP_AUTH_MODE=oidc"
echo "  GCP_PROJECT_NUMBER=${PROJECT_NUMBER}"
echo "  GCP_WIF_POOL_ID=${WIF_POOL_ID}"
echo "  GCP_WIF_PROVIDER_ID=${WIF_PROVIDER_ID}"
echo "  GCP_SERVICE_ACCOUNT_EMAIL=${INVOKER_SA_EMAIL}"
