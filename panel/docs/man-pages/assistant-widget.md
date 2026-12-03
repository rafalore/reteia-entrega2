---
title: NAME
description: AiFirstWidget.astro — Widget client-side del asistente AI-First del sitio (CW-145, gating CW-146, seguridad de endpoints CW-147): flag build-time PUBLIC_ASSISTANT_ENABLED, gate de disponibilidad estricto en /health (enabled + provider_healthy + indexed_pages), FAB, modal de eleccion, chat con render por component_key, tutorial, API window.CwAssistant, auto-open con ?cwassistant=1 y link del header revelado solo si el servicio es usable.
audience: developer
tags: [man, pages, assistant, widget, astro, frontend, cw-145, cw-146, cw-147]
last_verified: 2026-10-04
status: draft
---
# NAME

AiFirstWidget.astro — Widget del asistente AI-First de www.comway.com.ar
(CW-145; gating real y deploy CW-146). Componente 100% client-side (script
`is:inline`, sin hidratacion): renderiza el FAB, la modal de eleccion, la
ventana de chat y el tutorial. Se monta en `CountryLayout.astro` (todas las
landings de pais) y se abre desde el link "Asistente IA" del header
(`data-assistant-open`).

# SYNOPSIS

```astro
---
import AiFirstWidget from './AiFirstWidget.astro';
import { ASSISTANT_ENABLED, ASSISTANT_API_URL } from '../config/assistant';
---
<!-- en CountryLayout.astro, antes de </body>; solo se renderiza si el flag build-time esta ON -->
{ASSISTANT_ENABLED && <AiFirstWidget assistantUrl={ASSISTANT_API_URL} />}
```

```js
// API expuesta (window.CwAssistant) — solo si el health gate fue usable:
window.CwAssistant.open();        // abre chat (fuerza choice 'assistant')
window.CwAssistant.isEnabled();   // boolean sincrono (cache post health)
// auto-open para demos: https://.../?cwassistant=1
// localStorage: 'cw-assistant-choice' (eleccion),
//   'cw-assistant-session' (session_id), 'cw-assistant-tutorial-seen'
```

# DESCRIPTION

**Flag build-time (CW-146)**: el widget solo existe en el HTML si
`PUBLIC_ASSISTANT_ENABLED` esta activo al buildear (`src/config/assistant.ts`,
default OFF). Con el flag OFF no hay widget, ni CSS, ni link "Asistente IA"
en el header: el sitio es 100% clasico y cero bytes del widget llegan al
cliente. La URL base del servicio es `PUBLIC_ASSISTANT_API_URL` (sin
trailing slash) y llega al script via `data-assistant-url`.

**Activacion**: al cargar, `GET {apiBase}/health`. El servicio se considera
usable solo si responde `status: 'ok'` Y `enabled: true` Y
`provider_healthy: true` Y `indexed_pages > 0`. Si cualquiera falla (backend
caido, deshabilitado, sin provider LLM configurado o sin contenido
indexado): no hay FAB ni modal, el link "Asistente IA" del header queda
oculto (se renderiza con `display: none` inline y el widget lo revela con
`revealHeaderLinks()` solo cuando el health es usable) y `window.CwAssistant`
es un no-op. El sitio queda 100% clasico. `apiBase` sale del atributo
`data-assistant-url` o same-origin por default.

**Seguridad de los endpoints (CW-147)**: `/api/chat` y `/api/leads` son
publicos y SIN token por diseno — cualquier clave embebida en un bundle
estatico es extrable, asi que una "publishable key" suma complejidad y cero
proteccion real. Las defensas estan del lado del servidor: allowlist CORS
por host (el navegador bloquea la lectura de respuestas cross-origin),
rate limit por sesion + **rate limit por IP (backstop CW-147,
`assistant/src/iprate.ts`)**, validacion/sanitizacion de body, longitud
maxima y honeypot en el lead. El token admin (`ASSISTANT_ADMIN_TOKEN`) solo
protege rutas admin (`/api/leads` GET, `/api/prompt`). Detalle en
[assistant-deploy.md](assistant-deploy.md) §3.

**Modal de eleccion** (primera visita, sin eleccion en localStorage):
"Probar el asistente IA" o "Ir al sitio clasico". La eleccion persiste; el
chat tiene un boton para cambiar a la version clasica.

**Chat**: mantiene `session_id` en localStorage (`cw-assistant-session`), lo
envia en `x-session-id` y guarda el que devuelve `meta.session_id`. Render
por `component_key` del contrato Answer: `card` (titulo/texto/CTA con
href), `lista` (items), `tabla` (columnas + filas), `formulario` (lead:
nombre* y email* requeridos, telefono/empresa/mensaje opcionales, mas
**honeypot** `website` oculto; POST a `/api/leads` con `origen:
'assistant-widget'` y `url` de la pagina actual), `vacio` (degradado, con
boton al sitio clasico). Muestra `fuentes` como chips al pie cuando
vienen. Todo el HTML del modelo pasa por escape (`esc`) antes de pintarse.

**Handoff vacío → formulario (CW-150)**: desde `MASTER_PROMPT_VERSION`
v1.1, cuando el modelo no tiene contexto del sitio para responder devuelve
`formulario` directamente (el orquestador convierte su `vacio` en
`formulario` con payload `{kind:'lead'}` — ver
[assistant-orchestrator.ts](assistant-orchestrator.md)); el widget lo
renderiza como cualquier otro formulario de lead, sin cambios de
contrato. `vacio` solo llega en degradados de sistema (cadena LLM agotada,
rechazo anti-inyección, output inválido).

**Tutorial**: overlay de 3 pasos (escribir pregunta, ver sugerencias,
pedir contacto) la primera vez que se abre el chat.

**Estilos**: todo con tokens CSS existentes del sitio (variables `--color-*`,
font family del theme, dark/light via `html.dark`); sin framework CSS
nuevo. Z-index alto por encima del drawer del header. El `<style>` va
`is:inline` con selectores ya namespaced por `#cw-ai-widget`: asi el CSS no
entra al chunk del layout cuando el flag build-time esta ON, y con el flag
OFF simplemente no existe en el HTML.

Project: Comway site (comway-FINAL)
Author: Reteia Team
License: MIT

# FILES

- Source: `src/components/AiFirstWidget.astro`
- Flag build-time: `src/config/assistant.ts` (`PUBLIC_ASSISTANT_ENABLED`,
  `PUBLIC_ASSISTANT_API_URL`)
- Mount: `src/layouts/CountryLayout.astro` (antes de `</body>`, gated por flag)
- Trigger: `src/components/Header.astro` (link "Asistente IA" gated por el
  mismo flag, renderizado oculto con `style="display: none"` +
  `data-assistant-open`; el widget lo revela solo si el health es usable)
- Test jsdom: `tests/assistant-widget-gate.test.js`
- Verificador E2E (GoDaddy-sim): `scripts/verify-assistant-e2e.mjs`
  (args `--site` / `--service`; verificado 11/11 PASS el 2026-10-04)
- Backend: `assistant/src/server.ts` (`/health`, `/api/chat`, `/api/leads`)
- Rate limit por IP (backstop): `assistant/src/iprate.ts`
- Config rate limits: `assistant/src/config.ts`
  (`ASSISTANT_IP_RATE_LIMIT_COUNT`, `ASSISTANT_IP_RATE_LIMIT_WINDOW_MS`)

# SEE ALSO

- [assistant-orchestrator.ts](assistant-orchestrator.md)
- [assistant-lead-capture.ts](assistant-lead-capture.md)
- [assistant-deploy.ts](assistant-deploy.md) — deploy GoDaddy + CORS + gate
