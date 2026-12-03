#!/usr/bin/env bash
#
# install-git-hooks.sh - Install local git hooks for the docs quality gate.
#
# There is no GitHub CI wired to this repository, so the docs validation gate
# (docs:validate) is enforced opt-in via a local pre-push hook. Running this
# script installs .git/hooks/pre-push; every `git push` then validates the
# docs vault first and blocks the push on validation errors.
#
# Usage:
#   bash scripts/install-git-hooks.sh        # install (idempotent)
#   bash scripts/install-git-hooks.sh --remove  # uninstall the hook
#
# Project: Reteia (comway-panel)
# Author: Reteia Team
# License: MIT

set -euo pipefail

PANEL_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
HOOK_PATH="$(git -C "$PANEL_ROOT" rev-parse --git-dir 2>/dev/null)/hooks/pre-push" || {
  echo "❌ No se encontró un repositorio git. Ejecutá este script desde el clon del panel."
  exit 1
}

if [[ "${1:-}" == "--remove" ]]; then
  if [[ -f "$HOOK_PATH" ]] && grep -q "reteia-docs-validate-hook" "$HOOK_PATH" 2>/dev/null; then
    rm -f "$HOOK_PATH"
    echo "✅ Hook pre-push desinstalado."
  else
    echo "💡 No hay un hook nuestro instalado; nada que quitar."
  fi
  exit 0
fi

if ! command -v bun >/dev/null 2>&1; then
  echo "⚠️  No se encontró 'bun' en el PATH. Instalalo primero (https://bun.sh) y volvé a correr este script."
  exit 1
fi

mkdir -p "$(dirname "$HOOK_PATH")"

cat > "$HOOK_PATH" <<EOF
#!/usr/bin/env bash
# reteia-docs-validate-hook — pre-push: run the docs quality gate before pushing.
# Installed by scripts/install-git-hooks.sh. Remove with: bash scripts/install-git-hooks.sh --remove
# Skip once with: git push --no-verify

PANEL_ROOT="${PANEL_ROOT}"
cd "\$PANEL_ROOT"

echo "🔍 Validando documentación (bun run docs:validate)…"
if bun run docs:validate; then
  exit 0
fi

echo ""
echo "❌ La validación de docs/ falló. El push quedó bloqueado."
echo "💡 Corré 'bun run docs:validate' para ver el detalle, corregí y volvé a intentar."
echo "   Si estás seguro/a (ej. guías en creación paralela), podés saltearlo con 'git push --no-verify'."
exit 1
EOF

chmod +x "$HOOK_PATH"
echo "✅ Hook pre-push instalado en $HOOK_PATH"
echo "💡 Cada 'git push' va a validar la documentación primero. Desinstalar: bash scripts/install-git-hooks.sh --remove"
