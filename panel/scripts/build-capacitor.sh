#!/usr/bin/env bash
# Build the Reteia panel and prepare the Capacitor native wrapper.
# This script is safe to run even when the Android/iOS SDKs are not installed:
# it builds the web assets first and falls back to copying them to www/ when
# `npx cap sync` cannot run.

set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
WWW_DIR="${ROOT_DIR}/www"

# shellcheck disable=SC1091
source "${ROOT_DIR}/.env" 2>/dev/null || true

cd "${ROOT_DIR}"

echo "[build-capacitor] Building panel web assets..."
bun run build

if [[ ! -d "${ROOT_DIR}/dist" ]]; then
  echo "[build-capacitor] ERROR: dist/ directory was not created by the build." >&2
  exit 1
fi

# Always keep a www/ copy as a fallback for manual native project setup.
echo "[build-capacitor] Copying dist/ -> www/..."
rm -rf "${WWW_DIR}"
cp -R "${ROOT_DIR}/dist" "${WWW_DIR}"

SYNC_OK=true

# Add Capacitor platforms if they are missing. This requires the native SDKs,
# so failures are reported but do not stop the build.
if [[ ! -d "${ROOT_DIR}/android" ]]; then
  echo "[build-capacitor] Android platform not found; trying npx cap add android..."
  if ! npx cap add android 2>&1 | tee "${ROOT_DIR}/android-add.log"; then
    echo "[build-capacitor] WARNING: npx cap add android failed (see android-add.log)." >&2
    SYNC_OK=false
  fi
fi

if [[ ! -d "${ROOT_DIR}/ios" ]]; then
  echo "[build-capacitor] iOS platform not found; trying npx cap add ios..."
  if ! npx cap add ios 2>&1 | tee "${ROOT_DIR}/ios-add.log"; then
    echo "[build-capacitor] WARNING: npx cap add ios failed (see ios-add.log)." >&2
    SYNC_OK=false
  fi
fi

if [[ "${SYNC_OK}" == "true" ]]; then
  echo "[build-capacitor] Syncing Capacitor platforms..."
  if npx cap sync 2>&1 | tee "${ROOT_DIR}/cap-sync.log"; then
    echo "[build-capacitor] Capacitor sync completed."
  else
    echo "[build-capacitor] WARNING: npx cap sync failed (see cap-sync.log). Web assets are available in www/." >&2
    SYNC_OK=false
  fi
fi

if [[ "${SYNC_OK}" != "true" ]]; then
  echo "[build-capacitor] Native sync incomplete, but web assets are ready in dist/ and www/."
  echo "[build-capacitor] To finish native setup, install the Android/iOS SDKs and run:"
  echo "  npx cap add android"
  echo "  npx cap add ios"
  echo "  npx cap sync"
fi

echo "[build-capacitor] Done."
