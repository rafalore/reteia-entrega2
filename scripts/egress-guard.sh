#!/usr/bin/env bash
# egress-guard.sh — firewall de egress parcial vía nftables (D8).
#
# Bloquea conexiones SALIENTES NUEVAS hacia rangos privados que este LXC
# no necesita alcanzar:
#   - 10.0.0.0/8        → mata exfiltración hacia LAN ajenas/VPNs
#   - 172.16.0.0/12     → idem (el tráfico de respuesta a ssh entrante
#                         NO se ve afectado: ct state established pasa primero)
#   - 100.64.0.0/10     → CGNAT, sin uso legítimo acá
#   - 169.254.0.0/16    → link-local / vector metadata-cloud (169.254.169.254)
#
# Permite: loopback (oif lo), 127.0.0.0/8, LAN de servicios 192.168.200.0/24
# (Ollama en 192.168.200.2:11435), y todo el tráfico established/related
# (respuestas a conexiones entrantes, p.ej. ssh del owner desde 172.16.x).
#
# La primera regla (ct state established,related accept) es crítica: sin
# ella las respuestas ssh hacia 172.16.0.0/12 se dropearían y cortaría la
# sesión del owner. NO quitar.
#
# Uso:
#   egress-guard.sh enable    # dry-run (nft -c) + aplicar + persistir
#   egress-guard.sh disable   # quitar reglas (reversible al instante)
#   egress-guard.sh status    # reglas, contadores y pruebas de conectividad
set -euo pipefail

NFT_TABLE="inet filter"
CHAIN="egress_guard"
CONF_DIR="/etc/nftables.conf.d"
CONF_FILE="$CONF_DIR/egress-guard.conf"
MAIN_CONF="/etc/nftables.conf"

chain_exists() { sudo nft list chain $NFT_TABLE $CHAIN >/dev/null 2>&1; }

rules_body() {
  cat <<'EOF'
    ct state established,related accept
    ct state invalid drop
    oifname "lo" accept
    ip daddr 127.0.0.0/8 accept
    ip daddr 192.168.200.0/24 accept
    ip daddr { 10.0.0.0/8, 172.16.0.0/12, 100.64.0.0/10, 169.254.0.0/16 } counter log prefix "egress-guard-drop: " limit rate 5/minute drop
EOF
}

jump_present() { sudo nft list chain $NFT_TABLE output 2>/dev/null | grep -q "jump $CHAIN"; }

enable() {
  # 1) Persistencia: conf.d + include en /etc/nftables.conf
  sudo mkdir -p "$CONF_DIR"
  sudo tee "$CONF_FILE" >/dev/null <<EOF
# egress-guard (D8) — generado por scripts/egress-guard.sh. NO editar a mano.
table inet filter {
  chain $CHAIN {
$(rules_body)
  }
}
EOF
  if ! grep -q "nftables.conf.d" "$MAIN_CONF" 2>/dev/null; then
    echo "include \"$CONF_DIR/*.conf\"" | sudo tee -a "$MAIN_CONF" >/dev/null
    echo "[i] include agregado a $MAIN_CONF"
  fi

  # 2) Aplicar en caliente (sin flush global: no tocaría la tabla de fail2ban)
  local tmp; tmp=$(mktemp)
  {
    chain_exists || echo "add chain $NFT_TABLE $CHAIN"
    echo "flush chain $NFT_TABLE $CHAIN"
    rules_body | sed "s/^    /add rule $NFT_TABLE $CHAIN /"
    if ! jump_present; then
      echo "add rule $NFT_TABLE output jump $CHAIN"
    fi
  } > "$tmp"
  echo "== dry-run (nft -c) =="; sudo nft -c -f "$tmp" && echo "check OK"
  sudo nft -f "$tmp"
  rm -f "$tmp"
  echo "[✓] egress-guard habilitado"
  status
}

disable() {
  if chain_exists; then
    sudo nft flush chain $NFT_TABLE $CHAIN
  fi
  if jump_present; then
    # borrar la regla jump por handle
    local handle
    handle=$(sudo nft -a list chain $NFT_TABLE output \
      | awk -v c="$CHAIN" '/jump/ && index($0, "jump " c) {print $NF}' | head -1)
    [ -n "${handle:-}" ] && sudo nft delete rule $NFT_TABLE output handle "$handle"
  fi
  sudo rm -f "$CONF_FILE"
  echo "[✓] egress-guard deshabilitado (quedó la cadena vacía, inofensiva)"
}

status() {
  echo "== reglas =="
  sudo nft list chain $NFT_TABLE $CHAIN 2>/dev/null || echo "(cadena $CHAIN no existe)"
  echo
  echo "== jump en output =="
  jump_present && echo "presente" || echo "AUSENTE (guard deshabilitado)"
  echo
  echo "== pruebas =="
  local code
  code=$(curl -s -o /dev/null -w '%{http_code}' -m 5 http://192.168.200.2:11435/api/tags || echo FAIL)
  echo "Ollama 192.168.200.2:11435  -> HTTP $code (401/200 = OK, TCP abierto)"
  code=$(curl -s -o /dev/null -w '%{http_code}' -m 8 https://api.groq.com/ || echo FAIL)
  echo "api.groq.com (TLS externo) -> HTTP $code (esperado 200/301/403/404)"
  code=$(curl -s -o /dev/null -w '%{http_code}' -m 5 http://127.0.0.1:4323/health || echo FAIL)
  echo "assistant localhost:4323   -> $code"
  code=$(curl -s -o /dev/null -w '%{http_code}' -m 5 http://127.0.0.1:4322/health || echo FAIL)
  echo "panel localhost:4322       -> $code"
  local drop
  drop=$(timeout 3 curl -s -o /dev/null -w '%{http_code}' http://169.254.169.254/ 2>/dev/null || echo BLOQUEADO)
  echo "169.254.169.254 (metadata) -> $drop (esperado BLOQUEADO/timeout)"
  ss -tln | grep -q ':22 ' && echo "sshd puerto 22             -> escuchando"
}

case "${1:-}" in
  enable)  enable ;;
  disable) disable ;;
  status)  status ;;
  *) echo "Uso: $0 {enable|disable|status}" >&2; exit 64 ;;
esac
