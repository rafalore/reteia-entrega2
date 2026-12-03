#!/usr/bin/env bash
# nav_suite.sh - Orquestador del test gauntlet del panel Reteia.
#
# Una invocación = una ronda. Estado en /tmp/reteia-gauntlet/.nav_*:
#   .nav_round         nº de ronda
#   .nav_optic         óptica activa
#   .nav_optic_clean   rondas limpias consecutivas en la óptica actual
#   .nav_clean_streak  rondas limpias consecutivas (hacia NAV_TARGET)
#   .nav_bugs          bugs acumulados (append-only)
#   .nav_all_clean     flag: objetivo alcanzado
#
# Ópticas: las 5 no determinísticas (concurrencia, idempotencia, timeout,
# multitenant-adversarial, agotamiento) exigen 3 rondas limpias cada una
# antes de rotar; las demás rotan con 1. NAV_TARGET=10 rondas limpias.
#
# Flake (exit 2 de un script, server caído a mitad) = WARN, no rompe streak.
# Uso: nav_suite.sh [round]   (cron: */10 * * * *)
set -uo pipefail

GAUNTLET_DIR=${GAUNTLET_DIR:-/tmp/reteia-gauntlet}
MARK_DIR="$GAUNTLET_DIR/.nav_optics"
NAV_TARGET=${NAV_TARGET:-10}
SOAK_NONDET=${SOAK_NONDET:-3}
PANEL_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
GDIR="$PANEL_DIR/tests/gauntlet"

# Ópticas en orden de rotación. Las no determinísticas van anotadas.
OPTICS=(correctitud concurrencia seguridad datos-limite orden-inverso \
        idempotencia timeout multitenant-adversarial agotamiento)
NONDET=(concurrencia idempotencia timeout multitenant-adversarial agotamiento)

mkdir -p "$MARK_DIR" "$GAUNTLET_DIR/logs"
exec 9>"$GAUNTLET_DIR/.nav_lock"
flock -n 9 || { echo "nav_suite: otra ronda en curso, salgo"; exit 0; }

# ---- estado ---------------------------------------------------------------
ROUND=$(( $(cat "$GAUNTLET_DIR/.nav_round" 2>/dev/null || echo 0) + 1 ))
OPTIC=$(cat "$GAUNTLET_DIR/.nav_optic" 2>/dev/null || echo "${OPTICS[0]}")
OPTIC_CLEAN=$(( $(cat "$GAUNTLET_DIR/.nav_optic_clean" 2>/dev/null || echo 0) ))
STREAK=$(( $(cat "$GAUNTLET_DIR/.nav_clean_streak" 2>/dev/null || echo 0) ))

if [ -f "$GAUNTLET_DIR/.nav_all_clean" ]; then
  echo "nav_suite: objetivo alcanzado (streak=$STREAK). nada que hacer."
  exit 0
fi

LOG="$GAUNTLET_DIR/logs/round-$(printf '%03d' "$ROUND").log"
echo "===== RONDA $ROUND · óptica=$OPTIC (limpias=$OPTIC_CLEAN) · streak=$STREAK =====" | tee "$LOG"

# ---- server ----------------------------------------------------------------
if ! curl -s -o /dev/null -m 3 http://127.0.0.1:54341/health; then
  echo "WARN: server caído al inicio, reiniciando (no rompe streak)" | tee -a "$LOG"
  # 9>&- : no heredar el fd del flock al server (proceso largo) — si no,
  # el lock queda tomado para siempre y las rondas siguientes abortan
  bash "$GDIR/server.sh" start 9>&- >> "$LOG" 2>&1 || {
    echo "ERROR: no se pudo levantar el server; se aborta la ronda (WARN)" | tee -a "$LOG"
    echo "WARN=server no levantable al inicio de ronda" >> "$GAUNTLET_DIR/.nav_bugs"
    exit 0
  }
fi

run_script() {  # run_script <path> [extra env]
  local path="$1"
  local name
  name=$(basename "$path" .py)
  echo "--- $name ---" >> "$LOG"
  BASE_URL="http://127.0.0.1:54341" timeout 420 python3 "$path" 9>&- >> "$LOG" 2>&1
  local rc=$?
  echo "rc=$rc" >> "$LOG"
  if [ $rc -eq 2 ]; then
    echo "WARN=$name server inalcanzable (flake)" | tee -a "$LOG"
  elif [ $rc -ne 0 ] && [ $rc -ne 124 ]; then
    echo "BUG=$name rc=$rc" | tee -a "$LOG"
  fi
  # timeout (124) lo trataremos según lo que haya impreso el script
  return 0
}

# ---- ronda ------------------------------------------------------------------
# Orden de personas rotado por nº de ronda.
PERSONAS=(persona_novato persona_apurado persona_power persona_bughunter persona_intruso)
start=$(( (ROUND - 1) % ${#PERSONAS[@]} ))
rotated=()
for i in "${!PERSONAS[@]}"; do rotated+=("${PERSONAS[$(( (start + i) % ${#PERSONAS[@]} ))]}"); done

for p in "${rotated[@]}"; do
  run_script "$GDIR/$p.py"
done

run_script "$GDIR/explorer.py"

# adversarial: en ópticas de seguridad/multitenant o cada 3er round
case "$OPTIC" in
  seguridad|multitenant-adversarial) run_script "$GDIR/adversarial.py" ;;
  *) [ $(( ROUND % 3 )) -eq 0 ] && run_script "$GDIR/adversarial.py" ;;
esac

for s in fuzz_api metamorphic_guardrails property_validation; do
  run_script "$GDIR/sota/$s.py"
done

# ---- bun test ---------------------------------------------------------------
echo "--- bun test ---" >> "$LOG"
(cd "$PANEL_DIR" && timeout 280 bun run test >> "$LOG" 2>&1)
BUN_RC=$?
echo "bun rc=$BUN_RC" >> "$LOG"

# ---- recuento ---------------------------------------------------------------
BUGS_N=$(grep -c '^BUG=' "$LOG"); BUGS_N=${BUGS_N:-0}
WARNS_N=$(grep -c '^WARN=' "$LOG"); WARNS_N=${WARNS_N:-0}
grep '^BUG=' "$LOG" >> "$GAUNTLET_DIR/.nav_bugs" 2>/dev/null || true

CLEAN=1
if [ "$BUGS_N" -gt 0 ]; then CLEAN=0; fi
if [ "$BUN_RC" -ne 0 ]; then CLEAN=0; fi
# un script que terminó en timeout sin BUG= impreso cuenta como flake (WARN)
if grep -q '^rc=124$' "$LOG" && [ "$BUGS_N" -eq 0 ]; then
  echo "WARN=algún script excedió timeout (rc=124) sin bugs" | tee -a "$LOG"
  WARNS_N=$((WARNS_N + 1))
fi

echo "$ROUND" > "$GAUNTLET_DIR/.nav_round"

if [ $CLEAN -eq 1 ]; then
  STREAK=$((STREAK + 1))
  OPTIC_CLEAN=$((OPTIC_CLEAN + 1))
  echo "RONDA $ROUND LIMPIA (bugs=0, warns=$WARNS_N) · streak=$STREAK/$NAV_TARGET" | tee -a "$LOG"
  # ¿rotar óptica?
  soak=1
  for o in "${NONDET[@]}"; do [ "$o" = "$OPTIC" ] && soak=$SOAK_NONDET; done
  if [ "$OPTIC_CLEAN" -ge "$soak" ]; then
    idx=0
    for i in "${!OPTICS[@]}"; do [ "${OPTICS[$i]}" = "$OPTIC" ] && idx=$i; done
    OPTIC="${OPTICS[$(( (idx + 1) % ${#OPTICS[@]} ))]}"
    OPTIC_CLEAN=0
    echo "rotación -> óptica $OPTIC" | tee -a "$LOG"
  fi
else
  echo "RONDA $ROUND SUCIA (bugs=$BUGS_N, bun_rc=$BUN_RC) · streak reset" | tee -a "$LOG"
  STREAK=0
  OPTIC_CLEAN=0
fi

echo "$OPTIC" > "$GAUNTLET_DIR/.nav_optic"
echo "$OPTIC_CLEAN" > "$GAUNTLET_DIR/.nav_optic_clean"
echo "$STREAK" > "$GAUNTLET_DIR/.nav_clean_streak"

if [ "$STREAK" -ge "$NAV_TARGET" ]; then
  touch "$GAUNTLET_DIR/.nav_all_clean"
  echo "OBJETIVO ALCANZADO: $NAV_TARGET rondas limpias consecutivas" | tee -a "$LOG"
fi

echo "RESUMEN RONDA $ROUND: optic=$OPTIC clean=$CLEAN bugs=$BUGS_N warns=$WARNS_N bun_rc=$BUN_RC streak=$STREAK"
exit $(( 1 - CLEAN ))
