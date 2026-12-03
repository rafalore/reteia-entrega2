# Panel IA — Resellable

> Panel de administración centralizado para generar contenido con IA, gestionar redes sociales, publicar en blog y medir KPIs.
> Diseñado para ser portable: no contiene datos específicos de cliente ni de servidor en el código fuente.

## Requisitos

- **Sistema operativo:** Linux (recomendado Ubuntu/Debian o container LXC).
- **Runtime:** [Bun](https://bun.sh/) 1.1 o superior.
- **Base de datos:** SQLite (incluida vía `bun:sqlite`).
- **Memoria RAM:** mínimo 1 GB (2 GB recomendado).
- **Disco:** mínimo 2 GB libres.
- **Red:** acceso a los servicios de IA y redes sociales que se vayan a usar.

## Instalación rápida

Ver [`docs/guides/INSTALLATION.md`](docs/guides/INSTALLATION.md) para la guía completa paso a paso.

Resumen:
```bash
git clone <repo> /opt/ai-panel
cd /opt/ai-panel/panel
cp .env.example .env
# Editar .env con tus credenciales y URLs
bun install
bun run migrate
bun run create-admin
bun run build
systemctl --user enable --now ai-panel.service
systemctl --user enable --now ai-panel-watchdog.service
```

## Nuevos módulos (Fases 1-4)

- **Inteligencia social (`/admin/social/intel`):** insights automáticos, ranking de creativos, predicción de performance y mejores horarios de publicación.
- **Gestión unificada de redes (`/admin/social`):** dashboard, inbox unificado, calendario editorial y health check de cuentas.
- **Billing y créditos (`/admin/billing`):** cobro mensual por cantidad de cuentas, registro de pagos y dashboard de créditos de proveedores con actualización automática (OpenRouter) y carga manual.

Ver documentación específica en `docs/INTELIGENCIA_SOCIAL.md`, `docs/REDES_SOCIALES.md`, `docs/BILLING_MENSUAL.md` y `docs/CREDITOS_PROVEEDORES.md`.

## Estructura

- `src/` — código fuente del panel.
- `docs/` — documentación de funcionalidades y guías de usuario.
- `docs/guides/` — guías de usuario en español.
- `scripts/` — migraciones, tests, watchdog.
- `database/` — base de datos SQLite y backups.
- `public/generated/` — imágenes y videos generados.

## Documentación

- Guías de usuario: `docs/guides/INDEX.md`
- Conexión de redes sociales: `docs/REDES_SOCIALES.md`
- Inteligencia social: `docs/INTELIGENCIA_SOCIAL.md`
- Billing mensual: `docs/BILLING_MENSUAL.md`
- Créditos de proveedores: `docs/CREDITOS_PROVEEDORES.md`
- Memoria técnica: `MEMORY.md`
- Backlog: `BACKLOG.md`
- Workflow de desarrollo: `WORKFLOW.md`
- Framework de KPIs: `KPI_FRAMEWORK.md`
- Seguridad: `SECURITY.md`

## Comandos útiles

```bash
bun run build                  # Compilar
bun test                       # Tests unitarios
bun run test:mobile            # Tests de menú móvil (Playwright)
bun run scripts/stress-test.ts # Smoke test de carga
bun run scripts/e2e-test.ts    # Tests end-to-end
bun run migrate                # Migraciones
bun run create-admin           # Crear usuario administrador
```

## Portabilidad

El panel está diseñado para poder replicarse en otro servidor sin modificar el código fuente:

- Todas las URLs, claves y datos sensibles se leen desde `.env` o se configuran por UI.
- `src/deploy.ts` usa variables de entorno (`DEPLOY_SSH_*`, `DEPLOY_TARGETS`) en lugar de valores fijos.
- Los defaults de `src/config.ts` apuntan a `localhost` y quedan vacíos para branding/email.
- Las guías de instalación genéricas están en `INSTALL.md`.

Para mover el panel a otro servidor:

1. Cloná el repo en la nueva ruta.
2. Copiá `.env` y ajustá `PANEL_URL`, `SITE_ROOT`, `DEPLOY_*` y credenciales de redes sociales.
3. Ejecutá `bun install`, `bun run migrate`, `bun run build` y `bun test`.

## Licencia

Uso exclusivo del cliente. No redistribuir sin autorización.
