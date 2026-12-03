---
title: Compilar Y Ejecutar La App Nativa (Capacitor)
description: El panel ya funciona como una PWA (Progressive Web App): tiene manifest.json, service worker e iconos. Capacitor toma esa misma web empaquetada en dist/ y la…
audience: user
tags: [guides, capacitor, compilar, ejecutar, app, nativa]
last_verified: 2026-11-12
status: draft
---
> [!TIP]
> Esta guía explica cómo envolver la PWA del panel con Capacitor para generar apps nativas de Android e iOS sin duplicar el trabajo de UI.

# 📱 Compilar y ejecutar la app nativa (Capacitor)

## ¿Qué es Capacitor en Reteia?

El panel ya funciona como una **PWA** (Progressive Web App): tiene `manifest.json`, service worker e iconos. Capacitor toma esa misma web empaquetada en `dist/` y la convierte en una app nativa para Android e iOS.

**Regla de oro:** no se reescribe la interfaz. La misma URL `/admin` y los mismos assets sirven para la PWA y para la app nativa.

## Requisitos previos

### Todos los entornos

- Node.js 18+ y Bun 1.1+.
- Cuenta con permisos de escritura en el directorio `panel/`.
- El archivo `.env` del panel configurado (ver `PANEL_URL`).

### Android

- Android Studio (versión más reciente recomendada).
- Android SDK con API 34+.
- Variable de entorno `ANDROID_HOME` apuntando al SDK.

### iOS

- macOS con Xcode 15+.
- Cuenta de desarrollador de Apple (para pruebas en dispositivo físico o distribución).

## Variables de entorno

El archivo `capacitor.config.ts` lee estas variables del `.env`:

| Variable | Valor por defecto | Descripción |
|----------|-------------------|-------------|
| `CAPACITOR_APP_ID` | `com.reteia.panel` | Bundle ID / Application ID de la app. |
| `CAPACITOR_APP_NAME` | `Reteia` | Nombre visible de la app. |
| `PANEL_URL` | `http://localhost:4322` | URL desde la que Capacitor cargará el panel. |

Ejemplo de configuración en `.env`:

```bash
PANEL_URL=https://panel.ejemplo.com
CAPACITOR_APP_ID=com.ejemplo.panel
CAPACITOR_APP_NAME=Panel Ejemplo
```

> [!WARNING]
> `PANEL_URL` debe ser accesible desde el dispositivo o emulador. Si usás `http://` en lugar de `https://`, Capacitor habilita tráfico en texto plano (`cleartext`) solo para desarrollo.

## Construir y sincronizar

El script `scripts/build-capacitor.sh` automatiza todo:

```bash
cd /home/claude/comway-FINAL/panel/
bash scripts/build-capacitor.sh
```

Este script:

1. Ejecuta `bun run build` para generar los assets en `dist/`.
2. Copia `dist/` a `www/` como respaldo.
3. Si faltan, crea los proyectos nativos con `npx cap add android` y `npx cap add ios`.
4. Sincroniza plugins y assets con `npx cap sync`.

Si los SDKs nativos no están instalados, el script termina con los assets web listos y muestra instrucciones para continuar manualmente.

### Pasos manuales (alternativa al script)

```bash
# 1. Compilar la web
bun run build

# 2. Agregar plataformas (solo la primera vez)
npx cap add android
npx cap add ios

# 3. Sincronizar después de cada cambio en la web o en plugins
npx cap sync
```

## Ejecutar en Android

1. Abrí Android Studio.
2. Seleccioná **Open** y abrí el directorio `/home/claude/comway-FINAL/panel/android/`.
3. Esperá a que Gradle termine de indexar.
4. Conectá un dispositivo con modo desarrollador habilitado o iniciá un emulador.
5. Presioná **Run ▶**.

### Desde la terminal

```bash
cd /home/claude/comway-FINAL/panel/android
./gradlew assembleDebug
```

El APK resultante estará en:

```
android/app/build/outputs/apk/debug/app-debug.apk
```

## Ejecutar en iOS

1. Abrí Xcode.
2. Seleccioná **Open a project or file** y abrí `/home/claude/comway-FINAL/panel/ios/App/App.xcworkspace`.
3. Seleccioná tu equipo de desarrollo en **Signing & Capabilities**.
4. Elegí un simulador o dispositivo físico.
5. Presioná **Run ▶**.

> [!NOTE]
> Para ejecutar en un dispositivo físico necesitás una cuenta de desarrollador de Apple y un perfil de firma configurado.

## Plugins nativos incluidos

El wrapper inicial incluye estos plugins de Capacitor:

| Plugin | Uso típico en el panel |
|--------|--------------------------|
| `@capacitor/splash-screen` | Pantalla de inicio nativa mientras carga el panel. |
| `@capacitor/status-bar` | Color y estilo de la barra de estado. |
| `@capacitor/push-notifications` | Notificaciones push para aprobaciones y alertas. |
| `@capacitor/camera` | Subir fotos desde cámara o galería en flujos de contenido. |
| `@capacitor/share` | Compartir borradores, publicaciones o reportes. |

### Llamadas seguras desde el frontend

El módulo `src/native-bridge.ts` expone helpers que detectan si el código corre dentro del wrapper nativo y, si no, usan una alternativa web o un *no-op*:

```typescript
import {
  isNative,
  getPlatform,
  shareContent,
  capturePhoto,
  registerPushNotifications,
  hideSplashScreen,
} from './native-bridge';

// Detectar plataforma
if (isNative()) {
  console.log('Running on', getPlatform());
}

// Compartir (usa hoja nativa o Web Share API)
await shareContent({ title: 'Mi publicación', url: 'https://ejemplo.com' });

// Cámara solo en nativo; en web hay que usar un input file
if (isNative()) {
  const photo = await capturePhoto({ source: 'camera', resultType: 'base64' });
}

// Ocultar splash screen nativo
await hideSplashScreen();
```

## Flujo de trabajo recomendado

1. Desarrollá y probá los cambios en el navegador como PWA primero.
2. Ejecutá `bash scripts/build-capacitor.sh` para regenerar assets y sincronizar.
3. Abrí el proyecto nativo en Android Studio o Xcode.
4. Corré la app en un emulador o dispositivo real.
5. Para publicar, usá los flujos oficiales de Google Play Console y App Store Connect.

## Solución de problemas

| Síntoma | Causa probable | Solución |
|---|---|---|
| `npx cap sync` no encuentra plataformas | No se ejecutó `npx cap add android/ios` | Corré el script `build-capacitor.sh` o agregá las plataformas manualmente |
| La app nativa muestra pantalla en blanco | `PANEL_URL` no es accesible desde el dispositivo | Verificá red, certificado SSL y que la URL esté bien en `.env` |
| Android rechaza tráfico HTTP | `cleartext` deshabilitado por defecto | Usá HTTPS en producción; para desarrollo local `PANEL_URL` con `http://` habilita `cleartext` |
| iOS no abre la URL | `allowNavigation` o ATS bloquea el dominio | Verificá que el dominio esté en `allowNavigation` de `capacitor.config.ts` y que ATS permita el dominio |
| Los cambios de UI no se ven | No se sincronizó `dist/` con la plataforma nativa | Ejecutá `npx cap sync` después de cada `bun run build` |

## Archivos clave

- `capacitor.config.ts` — configuración de Capacitor (appId, appName, webDir, server URL).
- `src/native-bridge.ts` — helpers seguros para llamar a plugins nativos.
- `scripts/build-capacitor.sh` — script de build y sincronización.
- `android/` — proyecto Android generado por `npx cap add android`.
- `ios/` — proyecto iOS generado por `npx cap add ios`.
