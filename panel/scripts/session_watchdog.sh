#!/usr/bin/env bash
# session_watchdog.sh — self-resume watchdog for the Kimi session (LXC 2007, Reteia panel).
# Fleet recipe adapted from CT 2010 (SgChat) SELF_RESUME_WATCHDOG_RECIPE.md:
# each LXC runs its OWN watchdog; never orchestrate peers.
#
# Each tick (cron */10, flock singleton):
#   1. HEALTH: comway-panel.service active? restart if not.
#   2. WORK DETECTION (free signals): pending mailbox MSG, STALE test sectors,
#      WORKFLOW_STATE.md cycle_in_progress.
#   3. ANTI-DOUBLE-DRIVER: any fresh Kimi wire.jsonl (<20m) => a driver is alive => exit.
#   4. RESUME: kimi -p -S <orchestrator SID> --auto, bounded cycle, owner CWD.
# Guards: flock singleton, .watchdog_off kill switch, marker pgrep serialization.
# Selftest: SELFTEST=1 bash scripts/session_watchdog.sh (prints signals + decision).
set -uo pipefail

REPO=/home/claude/comway-FINAL/panel
OWNER_CWD=/home/claude
KIMI=/home/claude/.kimi-code/bin/kimi
BUN=/home/claude/.bun/bin/bun
STALE_MIN=20
RESUME_TIMEOUT=900
PANEL_PORT=4322
STATE_DIR="$REPO/database/ops/watchdog"
MARKER="session-watchdog-resume"
OFF_SWITCH="$REPO/.watchdog_off"
WORKFLOW_STATE="$REPO/WORKFLOW_STATE.md"
INBOX_2007=/mnt/mail/inbox/2007
INBOX_RETEIA=/mnt/mail/inbox/reteia
SELFTEST=${SELFTEST:-0}

mkdir -p "$STATE_DIR"
log() { echo "[$(date '+%F %T')] $*"; }
say() { if [ "$SELFTEST" = "1" ]; then echo "$*"; fi; }

# --- 0. kill switch -----------------------------------------------------------
if [ -f "$OFF_SWITCH" ]; then
  log "watchdog OFF (.watchdog_off present)"; say "DECISION: OFF (kill switch)"; exit 0
fi

# --- 1. health ----------------------------------------------------------------
health_ok=1
if curl -fsS -m 5 "http://localhost:$PANEL_PORT/health" >/dev/null 2>&1; then
  say "HEALTH: panel :$PANEL_PORT up"
else
  health_ok=0
  log "HEALTH FAIL — restarting comway-panel.service"
  say "HEALTH: panel DOWN — restart issued"
  export XDG_RUNTIME_DIR=/run/user/$(id -u)
  systemctl --user restart comway-panel.service >/dev/null 2>&1 || log "WARN: systemctl restart failed"
fi

# --- 2. work detection (free signals only) ------------------------------------
pending_msg=0
for inbox in "$INBOX_2007" "$INBOX_RETEIA"; do
  if find "$inbox" -maxdepth 1 -name '*.md' 2>/dev/null | grep -q .; then
    pending_msg=1; break
  fi
done
say "WORK: pending mailbox MSG = $pending_msg"

stale_sectors=""
if [ -x "$BUN" ] && [ -d "$REPO" ]; then
  stale_sectors=$(cd "$REPO" && timeout 120 "$BUN" run test:state 2>/dev/null | grep -oE '[0-9]+ STALE' | grep -oE '^[0-9]+')
  stale_sectors=${stale_sectors:-0}
else
  stale_sectors="?"
fi
say "WORK: STALE test sectors = $stale_sectors"

cycle_open=0
if [ -f "$WORKFLOW_STATE" ] && grep -qiE '^\s*cycle_in_progress\s*:\s*true' "$WORKFLOW_STATE" 2>/dev/null; then
  cycle_open=1
fi
say "WORK: WORKFLOW_STATE cycle_in_progress = $cycle_open"

work_detected=0
[ "$pending_msg" = "1" ] && work_detected=1
[ "$stale_sectors" != "0" ] && [ "$stale_sectors" != "?" ] && work_detected=1
[ "$cycle_open" = "1" ] && work_detected=1
say "WORK: detected = $work_detected"

# --- 3. anti-double-driver ----------------------------------------------------
driver_fresh=0
if find "$HOME/.kimi-code/sessions" -name 'wire.jsonl' -mmin "-$STALE_MIN" 2>/dev/null | grep -q .; then
  driver_fresh=1
fi
say "DRIVER: fresh wire.jsonl <${STALE_MIN}m = $driver_fresh"

if [ "$work_detected" = "0" ]; then
  log "idle (no work)"; say "DECISION: IDLE — exit"; exit 0
fi
if [ "$driver_fresh" = "1" ]; then
  log "work pending but a driver is alive — defer"; say "DECISION: SIGO (driver alive, work deferred)"; exit 0
fi

# --- 4. resume orchestrator session -------------------------------------------
if pgrep -f "$MARKER" >/dev/null 2>&1; then
  log "resume already in flight"; say "DECISION: SIGO (resume in flight)"; exit 0
fi

# resolve orchestrator SID = session with freshest main wire
sid_file="$STATE_DIR/orchestrator_session_id"
sid=$(for w in "$HOME"/.kimi-code/sessions/*/session_*/agents/main/wire.jsonl; do
        [ -f "$w" ] && stat -c '%Y %n' "$w"
      done | sort -rn | head -1 | sed -E 's/.*session_([0-9a-fA-F-]+)\/.*/\1/')
if [ -z "$sid" ]; then
  sid=$(cat "$sid_file" 2>/dev/null)
fi
if [ -z "$sid" ]; then
  log "ERROR: no orchestrator session found"; say "DECISION: BLOCKED (no SID)"; exit 1
fi
echo "$sid" > "$sid_file"
say "RESUME: target session = $sid"

prompt="[$MARKER] Read $WORKFLOW_STATE.md (create it if absent) and /home/claude/comway-FINAL/panel/MEMORY.md conventions, then do exactly ONE bounded cycle of pending work: process pending MSG in /mnt/mail/inbox/2007 and /mnt/mail/inbox/reteia (move to .done/ after processing), re-test and fix STALE sectors per the test skill, or close the open cycle. Update WORKFLOW_STATE.md when done. Then exit. Do not touch other LXC."

log "RESUME $sid (timeout ${RESUME_TIMEOUT}s)"
rc=0
cd "$OWNER_CWD" && timeout "$RESUME_TIMEOUT" "$KIMI" -p -S "$sid" --auto "$prompt" \
  > "$STATE_DIR/last_resume.log" 2>&1 || rc=$?
echo "$(date -u +%FT%TZ) rc=$rc sid=$sid" >> "$STATE_DIR/resume_history.jsonl"

case "$rc" in
  0)   log "resume completed clean" ;;
  124) log "resume hit timeout ${RESUME_TIMEOUT}s (will continue next tick)" ;;
  *)   log "resume rc=$rc — check last_resume.log" ;;
esac
say "DECISION: REANUDO (resumed $sid, rc=$rc)"
exit "$rc"
