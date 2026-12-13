#!/usr/bin/env bash
# Upload a built static directory to a Cloudflare Pages project as its production deployment (ADR-0114).
#
#   scripts/deploy-pages.sh <project-name> <directory>
#
# Needs CLOUDFLARE_API_TOKEN (permission: Account → Cloudflare Pages → Edit) and CLOUDFLARE_ACCOUNT_ID in the
# environment. On first use it creates the Pages project (Direct Upload, production branch `main`), so the
# maintainer never has to create it by hand. Used by .github/workflows/deploy.yml (production, `tonnage`) and
# .github/workflows/deploy-staging.yml (staging, `tonnage-staging`).
set -euo pipefail

WRANGLER_VERSION=4.173.1

project=${1:?usage: deploy-pages.sh <project-name> <directory>}
dir=${2:?usage: deploy-pages.sh <project-name> <directory>}
: "${CLOUDFLARE_API_TOKEN:?CLOUDFLARE_API_TOKEN is not set}"
: "${CLOUDFLARE_ACCOUNT_ID:?CLOUDFLARE_ACCOUNT_ID is not set}"

if [[ ! "$project" =~ ^[a-z0-9][a-z0-9-]{0,57}$ ]]; then
  echo "::error::'$project' is not a valid Pages project name (lowercase letters, digits and dashes)."
  exit 1
fi
if [ ! -f "$dir/index.html" ]; then
  echo "::error::$dir/index.html not found. Build the app first (pnpm build)."
  exit 1
fi

api="https://api.cloudflare.com/client/v4/accounts/${CLOUDFLARE_ACCOUNT_ID}/pages/projects"
body=$(mktemp)
trap 'rm -f "$body"' EXIT

status=$(curl -sS -o "$body" -w '%{http_code}' \
  -H "Authorization: Bearer ${CLOUDFLARE_API_TOKEN}" "$api/$project")

if [ "$status" = 200 ]; then
  echo "Cloudflare Pages project '$project' exists."
elif [ "$status" = 404 ]; then
  echo "Cloudflare Pages project '$project' not found; creating it (production branch: main)."
  status=$(curl -sS -o "$body" -w '%{http_code}' -X POST \
    -H "Authorization: Bearer ${CLOUDFLARE_API_TOKEN}" \
    -H 'Content-Type: application/json' \
    --data "{\"name\":\"${project}\",\"production_branch\":\"main\"}" "$api")
  if [ "$status" != 200 ]; then
    echo "::error::Creating the Pages project '$project' failed (HTTP $status):"
    cat "$body"
    exit 1
  fi
  echo "Created. Its address is in the Cloudflare dashboard under Workers & Pages → $project."
else
  echo "::error::The Cloudflare API answered HTTP $status for project '$project'. Check that CLOUDFLARE_API_TOKEN has Account → Cloudflare Pages → Edit and that CLOUDFLARE_ACCOUNT_ID is the account that owns it."
  cat "$body"
  exit 1
fi

# --branch=main makes this the project's production deployment (the project's production branch is main).
npx --yes "wrangler@${WRANGLER_VERSION}" pages deploy "$dir" \
  --project-name="$project" \
  --branch=main
