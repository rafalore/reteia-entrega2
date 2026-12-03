#!/usr/bin/env bash
set -euo pipefail

# Setup Let's Encrypt SSL for Reteia panel.
# Usage:
#   sudo PANEL_DOMAIN=panel.example.com ./scripts/setup-ssl.sh
#
# Requirements:
#   - Domain DNS A/AAAA record points to this server's public IP.
#   - Ports 80 and 443 are reachable from the internet.
#   - This script must run as root (certbot writes to /etc/letsencrypt).

PANEL_DOMAIN="${PANEL_DOMAIN:-}"
ADMIN_EMAIL="${ADMIN_EMAIL:-}"

if [ -z "$PANEL_DOMAIN" ]; then
  echo "ERROR: set PANEL_DOMAIN env variable."
  echo "Example: sudo PANEL_DOMAIN=panel.comway.com.ar ADMIN_EMAIL=admin@comway.com.ar ./scripts/setup-ssl.sh"
  exit 1
fi

if [ -z "$ADMIN_EMAIL" ]; then
  echo "ERROR: set ADMIN_EMAIL env variable for Let's Encrypt notifications."
  exit 1
fi

if [ "$EUID" -ne 0 ]; then
  echo "ERROR: run as root or with sudo."
  exit 1
fi

echo "Setting up SSL for domain: $PANEL_DOMAIN"

# -----------------------------------------------------------------------------
# 1. Install dependencies
# -----------------------------------------------------------------------------
if ! command -v nginx >/dev/null 2>&1; then
  echo "Installing nginx..."
  apt-get update
  apt-get install -y nginx
fi

if ! command -v certbot >/dev/null 2>&1; then
  echo "Installing certbot..."
  apt-get update
  apt-get install -y certbot python3-certbot-nginx
fi

# -----------------------------------------------------------------------------
# 2. Prepare webroot for ACME challenges
# -----------------------------------------------------------------------------
mkdir -p /var/www/certbot

# -----------------------------------------------------------------------------
# 3. Enable initial HTTP site (for ACME challenge + redirect)
# -----------------------------------------------------------------------------
NGINX_AVAILABLE="/etc/nginx/sites-available/reteia"
NGINX_ENABLED="/etc/nginx/sites-enabled/reteia"
DEFAULT_ENABLED="/etc/nginx/sites-enabled/default"

cp "nginx/reteia-http.conf" "$NGINX_AVAILABLE"
sed -i "s/PANEL_DOMAIN/$PANEL_DOMAIN/g" "$NGINX_AVAILABLE"

# Remove default site if present to avoid port 80 conflicts
if [ -f "$DEFAULT_ENABLED" ] || [ -L "$DEFAULT_ENABLED" ]; then
  rm -f "$DEFAULT_ENABLED"
fi

ln -sf "$NGINX_AVAILABLE" "$NGINX_ENABLED"
nginx -t && systemctl reload nginx

# -----------------------------------------------------------------------------
# 4. Obtain certificate
# -----------------------------------------------------------------------------
certbot certonly \
  --non-interactive \
  --agree-tos \
  --email "$ADMIN_EMAIL" \
  --webroot \
  -w /var/www/certbot \
  -d "$PANEL_DOMAIN"

# -----------------------------------------------------------------------------
# 5. Switch to HTTPS config
# -----------------------------------------------------------------------------
cp "nginx/reteia-https.conf" "$NGINX_AVAILABLE"
sed -i "s/PANEL_DOMAIN/$PANEL_DOMAIN/g" "$NGINX_AVAILABLE"
nginx -t && systemctl reload nginx

# -----------------------------------------------------------------------------
# 6. Auto-renewal (certbot ships with a systemd timer, verify it)
# -----------------------------------------------------------------------------
systemctl enable certbot.timer
systemctl start certbot.timer

echo ""
echo "SSL configured for https://$PANEL_DOMAIN"
echo "Certificate path: /etc/letsencrypt/live/$PANEL_DOMAIN/"
echo "Renewal timer: systemctl status certbot.timer"
echo ""
echo "Next steps:"
echo "  1. Update .env PANEL_URL=https://$PANEL_DOMAIN"
echo "  2. Update LinkedIn / social redirect URIs to https://$PANEL_DOMAIN/..."
echo "  3. Restart panel: systemctl --user restart comway-panel.service"
