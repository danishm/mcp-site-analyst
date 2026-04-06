#!/usr/bin/env bash
#
# Deploy mcp-site-analyst to Google Cloud Run
#
# Usage:
#   ./deploy.sh                    # Deploy with defaults
#   ./deploy.sh --token "mytoken"  # Set the auth token
#
# Prerequisites:
#   - gcloud CLI installed and authenticated
#   - Docker installed (for local builds) OR use --cloud-build
#
set -euo pipefail

# ─── Load .env ───────────────────────────────────────────────────────────────
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ENV_FILE="${SCRIPT_DIR}/.env"

if [ ! -f "${ENV_FILE}" ]; then
  echo "Error: .env file not found at ${ENV_FILE}"
  echo "Copy .env.example to .env and fill in your values:"
  echo "  cp .env.example .env"
  exit 1
fi

# shellcheck source=.env
set -a
source "${ENV_FILE}"
set +a

# ─── Configuration ───────────────────────────────────────────────────────────
PROJECT_ID="${GCP_PROJECT_ID:?Set GCP_PROJECT_ID in .env}"
REGION="${GCP_REGION:-us-central1}"
SERVICE_NAME="mcp-site-analyst"
SERVICE_ACCOUNT="${SERVICE_ACCOUNT_NAME:-web-analyst}@${PROJECT_ID}.iam.gserviceaccount.com"
IMAGE="gcr.io/${PROJECT_ID}/${SERVICE_NAME}"
GA4_PROPERTY_ID="${GA4_PROPERTY_ID:?Set GA4_PROPERTY_ID in .env}"

# Parse args
AUTH_TOKEN=""
CLOUD_BUILD=false
for arg in "$@"; do
  case $arg in
    --token)   shift; AUTH_TOKEN="$1"; shift ;;
    --token=*) AUTH_TOKEN="${arg#*=}" ;;
    --cloud-build) CLOUD_BUILD=true; shift ;;
    *) ;;
  esac
done

echo "╔════════════════════════════════════════════╗"
echo "║   Deploying MCP Site Analyst to Cloud Run  ║"
echo "╚════════════════════════════════════════════╝"
echo ""
echo "  Project:         ${PROJECT_ID}"
echo "  Region:          ${REGION}"
echo "  Service Account: ${SERVICE_ACCOUNT}"
echo "  Image:           ${IMAGE}"
echo "  Auth Token:      ${AUTH_TOKEN:+(set)}"
echo ""

# ─── Set project ─────────────────────────────────────────────────────────────
gcloud config set project "${PROJECT_ID}" --quiet

# ─── Enable required APIs ────────────────────────────────────────────────────
echo "→ Enabling required APIs..."
gcloud services enable \
  run.googleapis.com \
  containerregistry.googleapis.com \
  cloudbuild.googleapis.com \
  --quiet

# ─── Build ───────────────────────────────────────────────────────────────────
if [ "$CLOUD_BUILD" = true ]; then
  echo "→ Building with Cloud Build..."
  gcloud builds submit --tag "${IMAGE}" .
else
  echo "→ Building Docker image locally..."
  docker build -t "${IMAGE}" .
  echo "→ Pushing to Container Registry..."
  docker push "${IMAGE}"
fi

# ─── Deploy ──────────────────────────────────────────────────────────────────
echo "→ Deploying to Cloud Run..."

ENV_VARS="GA4_PROPERTY_ID=${GA4_PROPERTY_ID}"
if [ -n "${AUTH_TOKEN}" ]; then
  ENV_VARS="${ENV_VARS},MCP_AUTH_TOKEN=${AUTH_TOKEN}"
fi

gcloud run deploy "${SERVICE_NAME}" \
  --image "${IMAGE}" \
  --region "${REGION}" \
  --platform managed \
  --service-account "${SERVICE_ACCOUNT}" \
  --set-env-vars "${ENV_VARS}" \
  --port 8080 \
  --allow-unauthenticated \
  --memory 256Mi \
  --cpu 1 \
  --min-instances 0 \
  --max-instances 3 \
  --timeout 60 \
  --quiet

# ─── Get URL ─────────────────────────────────────────────────────────────────
SERVICE_URL=$(gcloud run services describe "${SERVICE_NAME}" \
  --region "${REGION}" \
  --format "value(status.url)")

echo ""
echo "╔════════════════════════════════════════════╗"
echo "║             Deployment Complete!            ║"
echo "╚════════════════════════════════════════════╝"
echo ""
echo "  Service URL:  ${SERVICE_URL}"
echo "  MCP Endpoint: ${SERVICE_URL}/mcp"
echo "  Health Check: ${SERVICE_URL}/health"
echo ""
echo "  Add to your mcp_config.json:"
echo ""
echo "  {"
echo "    \"mcpServers\": {"
echo "      \"site-analyst\": {"
echo "        \"httpUrl\": \"${SERVICE_URL}/mcp\","
if [ -n "${AUTH_TOKEN}" ]; then
echo "        \"headers\": {"
echo "          \"Authorization\": \"Bearer ${AUTH_TOKEN}\""
echo "        }"
fi
echo "      }"
echo "    }"
echo "  }"
echo ""
