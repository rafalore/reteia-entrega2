#!/usr/bin/env bash
# verify-sandbox.sh — imprime el systemd security score de las units Comway.
# Uso: scripts/verify-sandbox.sh
set -euo pipefail

echo "== comway-assistant.service (system) =="
systemd-analyze security comway-assistant.service 2>/dev/null \
  | grep -E "Overall exposure level" || echo "unit no encontrada"

echo
echo "== comway-panel.service (user) =="
systemd-analyze security --user comway-panel.service 2>/dev/null \
  | grep -E "Overall exposure level" || echo "unit no encontrada"

echo
echo "== Estado =="
systemctl is-active comway-assistant.service 2>/dev/null \
  | sed 's/^/assistant: /' || true
systemctl --user is-active comway-panel.service 2>/dev/null \
  | sed 's/^/panel:    /' || true
