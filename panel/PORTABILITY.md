# Portabilidad del Panel IA

> Este documento explica cómo mover el panel a otro servidor, qué se debe copiar y qué no, y cómo restaurar desde un backup.

## Principio de diseño

El panel está preparado para ser **100% portable**:

- No contiene datos de cliente ni de servidor hardcodeados en el código fuente.
- Todas las claves, URLs y credenciales sensibles se leen de `panel/.env` o de la base de datos.
- Los nombres de servicio, rutas y dominios son configurables.
- Las dependencias se instalan con `bun install` y no se versionan.

## Checklist para migrar a otro servidor

### 1. Preparar el servidor destino
- Linux (Ubuntu 22.04/24.04, Debian 12 o similar).
- Bun 1.1+, Node.js 22.12+, Git, ffmpeg, openssl.
- Acceso SSH con usuario no-root y `systemd --user` disponible.

### 2. Instalar desde cero
```bash
cd /opt  # o la ruta que prefieras
git clone <URL_DEL_REPO> comway-FINAL
cd comway-FINAL/panel
./install.sh
```

### 3. Copiar lo que SÍ se puede mover

Las filas `public/generated/` y `public/brand/` son relativas a la **raíz del repo**
(siteRoot), no al directorio `panel/`.

| Origen | Destino | Qué contiene |
|---|---|---|
| `panel/.env` | `panel/.env` | Secrets, URLs, credenciales de redes/LLMs, deploy. |
| `panel/database/panel.db` | `panel/database/panel.db` | Base de datos SQLite con usuarios, cuentas, borradores, etc. |
| `panel/database/backups/` | `panel/database/backups/` | Backups locales automáticos. |
| `panel/database/ops/` | `panel/database/ops/` | Estado operativo: reportes del backlog-watchdog y similares. |
| `public/generated/` | `public/generated/` | Imágenes, videos y audio generados. |
| `public/brand/` | `public/brand/` | Logos, favicons y assets de marca subidos. |

Comando de ejemplo (rsync):
```bash
# Desde el servidor viejo
rsync -avz --progress \
  /opt/comway-FINAL/panel/.env \
  /opt/comway-FINAL/panel/database/panel.db \
  /opt/comway-FINAL/panel/database/backups/ \
  /opt/comway-FINAL/panel/database/ops/ \
  /opt/comway-FINAL/public/generated/ \
  /opt/comway-FINAL/public/brand/ \
  usuario@nuevo:/opt/comway-FINAL/panel/ usuario@nuevo:/opt/comway-FINAL/public/
```

> Asegurate de que los permisos del usuario destino sean correctos.

### 4. Ajustar configuración en el nuevo servidor

Editar `panel/.env`:
- `PANEL_URL` — usar la nueva IP o dominio (con `https://` si hay SSL).
- `SITE_ROOT` — solo si cambió la ruta relativa al panel.
- `DEPLOY_SSH_HOST`, `DEPLOY_SSH_KEY`, `DEPLOY_TARGETS` — si el hosting cambió.
- `TRUSTED_PROXIES` — IP del nuevo reverse proxy.
- `OLLAMA_URL` — apunta por defecto al LXC de Ollama de la red privada
  (`http://192.168.200.2:11435`); reajustarla a la IP/URL del servidor Ollama destino.

Además, actualizar las **OAuth redirect URIs** en cada app de red social para que apunten al nuevo dominio/IP.

### 5. Configurar HTTPS (opcional pero recomendado)

Si el servidor tiene dominio propio y puertos 80/443 abiertos:

```bash
cd /opt/comway-FINAL/panel
sudo PANEL_DOMAIN=panel.tudominio.com ADMIN_EMAIL=admin@tudominio.com ./scripts/setup-ssl.sh
```

Ver guía completa en `docs/guides/SSL_SETUP.md`.

Los archivos de nginx viajan con el repo (`nginx/reteia-http.conf` y `nginx/reteia-https.conf`) pero el certificado SSL se genera en el servidor destino; **no se copia** entre servidores.

### 6. Recompilar y reiniciar
```bash
cd /opt/comway-FINAL/panel
bun install
bun run migrate
bun run build
bun run test
systemctl --user daemon-reload
systemctl --user restart comway-panel.service
systemctl --user restart comway-watchdog.service
```

> **Schema vs migración:** `scripts/migrate.ts` migra datos/seed pero NO crea
> todas las tablas que `src/db.ts` crea al arrancar (faltan ~34 tablas nuevas,
> p. ej. `agent_runs`, `llm_calls`, `youtube_quota_usage`). El schema completo se
> completa en el **primer arranque del servicio**; `bun run migrate` no es un
> requisito para que el schema exista.

Antes de dar el servicio por migrado, verificá también:

- **Clave SSH para el deploy** — el flujo de deploy usa `DEPLOY_SSH_KEY` (o el
  `ssh_key_path` configurado por sitio en la base) para conectarse por
  `ssh -i <clave>` + rsync. La clave privada debe existir en el nuevo servidor
  (p. ej. `~/.ssh/`), tener permisos `600` y ser accesible por el usuario que
  corre el panel (o cargarla vía `ssh-agent`/keychain).
- **Drop-in systemd para IPs privadas** — si el panel llama a servicios internos
  por IP privada (p. ej. Ollama en `192.168.200.x`), creá un drop-in para que
  el proceso resuelva DNS en orden IPv4-first:
  ```bash
  mkdir -p ~/.config/systemd/user/comway-panel.service.d/
  cat > ~/.config/systemd/user/comway-panel.service.d/allow-private-ips.conf <<'EOF'
  [Service]
  Environment=NODE_OPTIONS=--dns-result-order=ipv4first
  EOF
  systemctl --user daemon-reload
  systemctl --user restart comway-panel.service
  ```
  (Equivalente para servicios de sistema en
  `/etc/systemd/system/<servicio>.service.d/allow-private-ips.conf`.)

## Qué NO se debe mover

No copiar nunca estos directorios/archivos entre servidores:

- `node_modules/` y `panel/node_modules/` — se regeneran con `bun install`.
- `dist/` y `panel/dist/` — se regeneran con `bun run build`.
- `.astro/`, `.cache/`, `.bun/` locales del desarrollador.
- Bases de datos de test y artefactos locales del panel: `panel/database/panel-test-*.db`,
  `panel/database/e2e-test-*.db`, `panel/database/:memory:*`, `panel/test-results/`
  y logs (`*.log`, `panel/panel.log`, `panel/panel-server.log`).
- Claves SSH privadas (`~/.ssh/id_*`).
- Certificados SSL privados.
- Un backup de `.env` con secrets sin ajustar.

## Restaurar desde backup

### Backup manual de la base de datos
```bash
cd /opt/comway-FINAL/panel
sqlite3 database/panel.db ".backup database/backups/panel-$(date +%Y%m%d-%H%M%S).db"
```

### Restaurar una copia SQLite
```bash
cd /opt/comway-FINAL/panel
# Detener el panel
systemctl --user stop comway-panel.service

# Restaurar desde el backup más reciente
cp database/backups/panel-20260804-030000.db database/panel.db

# Iniciar
systemctl --user start comway-panel.service
```

### Backup completo del sistema
```bash
# En el servidor viejo
mkdir -p /tmp/comway-backup
cp -a /opt/comway-FINAL/panel/.env /tmp/comway-backup/env
# No incluir secrets en texto plano fuera del servidor de destino.

tar czf comway-backup-$(date +%Y%m%d-%H%M%S).tar.gz \
  -C /opt comway-FINAL/panel/.env \
  comway-FINAL/panel/database/panel.db \
  comway-FINAL/panel/database/backups \
  comway-FINAL/public/generated \
  comway-FINAL/public/brand
```

## Migrar solo el panel (sin el sitio web)

Si querés mover solo el panel y dejar el sitio Astro en otro lugar:
1. Clonar el repo completo igualmente.
2. Ajustar `SITE_ROOT` para que apunte al sitio Astro correcto.
3. Copiar solo `panel/.env`, `panel/database/` y los assets que necesite el panel.

## Consideraciones de seguridad

- Nunca subas `.env` a un repositorio público ni a un servidor web.
- Las claves SSH para deploy deben tener permisos `600`.
- Rotá `SESSION_SECRET`, `PANEL_ENCRYPTION_KEY` y `WATCHDOG_TOKEN` si sospechás que se filtraron (los datos cifrados previamente se perderán; se requieren tokens nuevos).

## Verificación final

Después de migrar:
1. `systemctl --user status comway-panel.service` debe decir `active (running)`.
2. `curl -s http://localhost:4322/health` debe devolver JSON con `healthy: true`.
3. Acceder a `/admin` e iniciar sesión.
4. Probar un build desde `/admin/deploy` o `cd /opt/comway-FINAL && bun run build`.

---

*Para la instalación desde cero ver `INSTALL.md`.*
