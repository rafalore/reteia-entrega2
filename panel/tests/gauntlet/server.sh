#!/usr/bin/env bash
# server.sh - Control del server de test del gauntlet Reteia.
# Uso: server.sh {start|stop|status|restart}
# Levanta el panel con DB/env propios en el puerto del gauntlet. Nunca toca
# los puertos 54324-54330 (los usa la suite playwright ajena).
set -uo pipefail

GAUNTLET_DIR=${GAUNTLET_DIR:-/tmp/reteia-gauntlet}
DB_PATH="$GAUNTLET_DIR/panel-gauntlet.db"
PORT=${GAUNTLET_PORT:-54341}
BASE_URL="http://127.0.0.1:$PORT"
PID_FILE="$GAUNTLET_DIR/server.pid"
SERVER_LOG="$GAUNTLET_DIR/server.log"
PANEL_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"

OLLAMA_TOKEN="${OLLAMA_API_KEY:-}"  # from the environment (.env); never hard-code the key

ENV_VARS=(
  "DATABASE_PATH=$DB_PATH"
  "NODE_ENV=test"
  "PORT=$PORT"
  "HOST=127.0.0.1"
  "PANEL_URL=$BASE_URL"
  "SESSION_SECRET=reteia-gauntlet-session-secret-32c!"
  "PANEL_ENCRYPTION_KEY=reteia-gauntlet-enc-key-32-chars!"
  "OLLAMA_URL=http://192.168.200.2:11435"
  "OLLAMA_API_KEY=$OLLAMA_TOKEN"
  "RETEIA_LICENSE_TOKEN="
  "RETEIA_LICENSE_PUBLIC_KEY="
  "YOUTUBE_CLIENT_ID=gauntlet-test-id"
  "YOUTUBE_CLIENT_SECRET=gauntlet-test-secret"
  "YOUTUBE_REDIRECT_URI=$BASE_URL/admin/youtube/callback"
  # Con proxy de confianza (como nginx en prod) para que el rate limiting por
  # IP funcione por cliente real y el gauntlet pueda probar las defensas.
  "TRUSTED_PROXIES=127.0.0.1"
)

server_env() {
  env "${ENV_VARS[@]}" "$@"
}

wait_health() {
  local tries=0
  while [ $tries -lt 60 ]; do
    if curl -s -o /dev/null -m 3 "$BASE_URL/health"; then
      return 0
    fi
    sleep 0.5
    tries=$((tries + 1))
  done
  return 1
}

cmd_start() {
  mkdir -p "$GAUNTLET_DIR"
  if curl -s -o /dev/null -m 3 "$BASE_URL/health"; then
    echo "server ya vivo en $BASE_URL"
    return 0
  fi
  echo "migrando $DB_PATH ..."
  (cd "$PANEL_DIR" && server_env bun run scripts/migrate.ts > "$GAUNTLET_DIR/migrate.log" 2>&1)
  local rc=$?
  if [ $rc -ne 0 ]; then
    echo "MIGRATE FALLÓ (rc=$rc), ver $GAUNTLET_DIR/migrate.log"
    return 1
  fi
  echo "levantando server en $BASE_URL ..."
  (cd "$PANEL_DIR" && setsid env "${ENV_VARS[@]}" bun run src/index.ts > "$SERVER_LOG" 2>&1 < /dev/null &)
  if wait_health; then
    ss -tlnp "sport = :$PORT" 2>/dev/null | grep -oE 'pid=[0-9]+' | cut -d= -f2 | sort -u | head -1 > "$PID_FILE" || true
    echo "server UP en $BASE_URL (pid $(cat "$PID_FILE" 2>/dev/null))"
    (cd "$PANEL_DIR" && server_env bun run tests/gauntlet/seed.ts)
    return 0
  fi
  echo "server no respondió /health; ver $SERVER_LOG"
  tail -5 "$SERVER_LOG"
  return 1
}

cmd_stop() {
  # Matar SOLO procesos cuyo cwd/env corresponden a nuestra DB/puerto.
  local pids
  pids=$(ss -tlnp "sport = :$PORT" 2>/dev/null | grep -oE 'pid=[0-9]+' | cut -d= -f2 | sort -u)
  if [ -z "$pids" ]; then
    echo "no hay server en puerto $PORT"
    rm -f "$PID_FILE"
    return 0
  fi
  for p in $pids; do kill "$p" 2>/dev/null; done
  sleep 1
  for p in $pids; do kill -9 "$p" 2>/dev/null; done
  rm -f "$PID_FILE"
  echo "server detenido"
}

cmd_status() {
  if curl -s -o /dev/null -m 3 "$BASE_URL/health"; then
    echo "UP $BASE_URL"
    return 0
  fi
  echo "DOWN"
  return 1
}

case "${1:-status}" in
  start) cmd_start ;;
  stop) cmd_stop ;;
  restart) cmd_stop; sleep 1; cmd_start ;;
  status) cmd_status ;;
  *) echo "uso: server.sh {start|stop|restart|status}"; exit 2 ;;
esac
