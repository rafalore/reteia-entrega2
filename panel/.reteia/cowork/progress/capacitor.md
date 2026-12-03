# Progreso: wrapper nativo con Capacitor

**Fecha:** 2026-08-24  
**Estado:** completado — listo para integración por el Lead.

## Resumen

Se implementó el wrapper nativo de Capacitor (Android + iOS) para el panel Reteia sin duplicar trabajo de UI. La misma PWA empaquetada en `dist/` alimenta la app nativa.

## Archivos creados/modificados

- `capacitor.config.ts` — configuración de Capacitor con `appId`, `appName`, `webDir: 'dist'`, `server.url` apuntando a `PANEL_URL` y plugins básicos.
- `package.json` — agregadas dependencias de Capacitor:
  - `@capacitor/core`, `@capacitor/android`, `@capacitor/ios`
  - `@capacitor/cli` (devDependency)
  - `@capacitor/splash-screen`, `@capacitor/status-bar`, `@capacitor/push-notifications`, `@capacitor/camera`, `@capacitor/share`
- `scripts/build-capacitor.sh` — build del panel, copia `dist/` a `www/`, agrega plataformas si faltan y corre `npx cap sync`.
- `src/native-bridge.ts` — helpers seguros para llamar plugins de Capacitor con *fallbacks* web.
- `android/` — proyecto Android generado con `npx cap add android`.
- `ios/` — proyecto iOS generado con `npx cap add ios`.
- `docs/guides/CAPACITOR.md` — guía paso a paso en español para compilar y ejecutar Android/iOS.
- `tsconfig.json` — incluido `capacitor.config.ts` para type-checking.
- `.gitignore` — excluidos `www/`, `android-add.log`, `ios-add.log`, `cap-sync.log`.

## Verificación

- `npx tsc --noEmit`: limpio, sin errores.
- `bash scripts/build-capacitor.sh`: ejecuta `bun run build`, copia a `www/` y sincroniza Android/iOS sin errores fatales.
- `npx cap sync`: sincroniza plugins y assets correctamente.

## Notas para el Lead

- No se tocaron los archivos compartidos protegidos: `src/index.ts`, `src/views.ts`, `src/help.ts`, `src/features.ts`, `docs/guides/INDEX.md`.
- Los proyectos nativos (`android/` e `ios/`) fueron generados automáticamente por Capacitor CLI y pueden regenerarse con `npx cap add android/ios` si es necesario.
- Para producción, revisar que `PANEL_URL` en `.env` use HTTPS y que el dominio esté en `allowNavigation` de `capacitor.config.ts`.
