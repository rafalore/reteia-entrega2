---
name: comway-godaddy-deploy
description: Build y deploy seguro del sitio Comway + Reteia al hosting GoDaddy (cpanel/shared) via rsync+SSH. Incluye build Astro, restructure de URLs AR/PY, deploy parcial de Reteia, y verificacion.
when_to_use: Cuando el usuario pida subir/deployar la pagina/web/sitio/landing de Comway o Reteia a GoDaddy, o verificar el build antes de deploy.
---

# Comway + Reteia — Deploy a GoDaddy

Procedimiento completo y seguro para subir el sitio estático Astro a GoDaddy Web Hosting Deluxe (cPanel Linux, SSH habilitado).

## 1. Requisitos

- Repo en `/home/claude/comway-FINAL`
- `bun` instalado y funcionando
- Python 3 (para `scripts/restructure-urls.py`)
- `sshpass` (si la clave SSH tiene passphrase)
- Clave SSH privada: `~/.ssh/godaddy_comway`
- Host/credenciales conocidas:
  - SSH host: `dfofzs4xipny@comway`
  - Passphrase: `Int3rsanlo@`
  - Remote docroot AR: `/home/dfofzs4xipny/public_html/`
  - Remote docroot PY: `/home/dfofzs4xipny/public_html/comway.com.py/`
  - Remote Reteia path: `/home/dfofzs4xipny/public_html/reteia/`

## 2. Build completo

```bash
cd /home/claude/comway-FINAL
bun run build
```

Esto genera `/home/claude/comway-FINAL/dist/` con:
- `dist/ar/` — sitio Argentina
- `dist/py/` — sitio Paraguay
- `dist/reteia/` — landing Reteia (ES + EN)
- assets compartidos (`_astro`, `brand`, `img`, etc.)

## 3. Restructurar URLs para dominios raíz

```bash
cd /home/claude/comway-FINAL
python3 scripts/restructure-urls.py
```

Genera:
- `dist-final-ar/` — listo para `public_html/` (sin `/ar/` en URLs)
- `dist-final-py/` — listo para `public_html/comway.com.py/` (sin `/py/` en URLs)

Variables opcionales:
```bash
AR_DOMAIN=comway.com.ar PY_DOMAIN=comway.com.py python3 scripts/restructure-urls.py
```

## 4. Deploy completo (AR + PY)

```bash
cd /home/claude/comway-FINAL
export DEPLOY_SSH_KEY=/home/claude/.ssh/godaddy_comway
export DEPLOY_SSH_HOST=dfofzs4xipny@comway
./scripts/deploy.sh
```

O manualmente con sshpass (clase con passphrase):

```bash
# AR
SSHPASS='Int3rsanlo@' sshpass -P 'passphrase' -e rsync -avz --delete-after \
  --exclude '.well-known' --exclude 'cgi-bin' --exclude '.htaccess' \
  -e "ssh -i /home/claude/.ssh/godaddy_comway -o StrictHostKeyChecking=accept-new" \
  /home/claude/comway-FINAL/dist-final-ar/ \
  dfofzs4xipny@comway:/home/dfofzs4xipny/public_html/

# PY
SSHPASS='Int3rsanlo@' sshpass -P 'passphrase' -e rsync -avz --delete-after \
  --exclude '.well-known' --exclude 'cgi-bin' --exclude '.htaccess' \
  -e "ssh -i /home/claude/.ssh/godaddy_comway -o StrictHostKeyChecking=accept-new" \
  /home/claude/comway-FINAL/dist-final-py/ \
  dfofzs4xipny@comway:/home/dfofzs4xipny/public_html/comway.com.py/
```

> **IMPORTANTE:** los `--exclude` evitan borrar `.well-known/` (SSL), `.htaccess` (rewrites) y `cgi-bin/`.

## 5. Deploy solo de Reteia (sin tocar el resto del sitio)

```bash
SSHPASS='Int3rsanlo@' sshpass -P 'passphrase' -e rsync -avz --delete-after \
  --exclude '.htaccess' \
  -e "ssh -i /home/claude/.ssh/godaddy_comway -o StrictHostKeyChecking=accept-new" \
  /home/claude/comway-FINAL/dist/reteia/ \
  dfofzs4xipny@comway:/home/dfofzs4xipny/public_html/reteia/
```

## 6. Verificación

```bash
# Comway AR
curl -s -o /dev/null -w "AR root: %{http_code}\n" https://comway.com.ar/

# Comway PY
curl -s -o /dev/null -w "PY root: %{http_code}\n" https://comway.com.py/

# Reteia ES
curl -s -o /dev/null -w "Reteia ES: %{http_code}\n" https://comway.com.ar/reteia/

# Reteia EN
curl -s -o /dev/null -w "Reteia EN: %{http_code}\n" https://comway.com.ar/reteia/en/
```

## 7. Reglas de seguridad y mantenimiento

- NUNCA commitear credenciales SSH/passphrase en el repo.
- NUNCA deployar sin build exitoso previo.
- NUNCA sobrescribir `.htaccess` remoto salvo indicación explícita del usuario.
- Siempre usar `--dry-run` primero si se cambian exclusiones o targets.
- **SIEMPRE actualizar el vault de Obsidian** cuando cambie este procedimiento:
  - `panel/docs/guides/BUILD_AND_DEPLOY.md`
  - `panel/docs/websites/RETEIA_LANDING.md` (si aplica)
  - Cualquier otra guía referenciada.
- El panel backend (`/panel`) NO se sube con este procedimiento; va por separado al VPS/LXC.

## 8. Verificación responsive (Playwright)

Antes de declarar "listo", ejecutar screenshots en múltiples viewports:

```bash
cd /home/claude/comway-FINAL
bunx playwright install chromium   # una sola vez
node scripts/screenshot-responsive.cjs https://comway.com.ar/reteia/
```

Genera:
- `/tmp/reteia-mobile.png`
- `/tmp/reteia-tablet.png`
- `/tmp/reteia-desktop.png`
- `/tmp/reteia-mobile-menu.png`

Y verifica que no haya scroll horizontal:

```bash
node scripts/measure-overflow.cjs https://comway.com.ar/reteia/
```

`docWidth` debe ser cercano a `windowWidth` (±10 px). Si es mucho mayor, hay desbordamiento.

## 9. Troubleshooting

| Síntoma | Causa probable | Solución |
|---|---|---|
| `Permission denied (publickey)` | passphrase mal o clave no cargada | Usar `sshpass -P 'passphrase'` con `SSHPASS` correcto |
| `rsync: change_dir failed` | El path remoto no existe | Verificar estructura con `ssh ... 'ls -la public_html/'` |
| 404 en /reteia/ | Falta carpeta o .htaccess incorrecto | Verificar que `dist/reteia/` se copió completo |
| Cambios de CSS no se reflejan | `_astro/` no se sincronizó | Subir también `dist/_astro/` a `public_html/_astro/` |
| Se borró SSL | Se omitió `--exclude '.well-known'` | Restaurar desde backup o reemitir certificado |
| Se rompieron redirecciones | Se sobreescribió `.htaccess` | Restaurar `.htaccess` desde `godaddy-backup/` |
| Scroll horizontal en mobile | Elemento con ancho fijo grande (ej. imagen watermark) | Corregir clase/atributos y re-deployar `_astro/` |
| Mucho espacio vacío entre secciones del landing | Padding vertical excesivo en `<section>` o márgenes internos grandes | Reducir `py-*` de las secciones y `mt-*`/`gap-*` entre títulos y contenido; verificar con screenshot full-page antes de deploy |

## 9. Backups relevantes

- Backup de GoDaddy: `/home/claude/godaddy-backup/`
- Reporte de cierre/procedimiento: `/home/claude/comway-FINAL/PROYECTO_CIERRE_REPORT.md`
- Script de deploy: `/home/claude/comway-FINAL/scripts/deploy.sh`
- Script de restructure: `/home/claude/comway-FINAL/scripts/restructure-urls.py`
