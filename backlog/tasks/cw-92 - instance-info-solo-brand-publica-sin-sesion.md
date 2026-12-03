---
id: CW-92
title: 'Seguridad: /api/v1/instance-info solo expone brand publica sin sesion'
status: Done
assignee: []
created_date: '2026-10-12 13:55'
labels: [seguridad, red-team]
milestone: m-0
dependencies: []
ordinal: 9200
---

# Contexto

Finding confirmado por CT 1013 (red-team engagement 2026-10-12, instancia
desechable :4330): `GET /api/v1/instance-info` respondia 200 sin autenticacion
y devolvia `panelUrl` real (https://reteia.comway.com.ar:27443), licencia,
uso agregado (counts de drafts/publications/users), whiteLabel e identidad
de email — material util para phishing/recon.

# Cambio

- `panel/src/index.ts` (route /api/v1/instance-info): sin sesion devuelve
  solo el subset publico de identidad de marca (company_name, slogan,
  logos, colores, panel_title, pwa colors) que necesita el service worker
  PWA para branding offline. Con sesion devuelve el payload completo.
- `panel/src/pwa.ts`: docstring de buildInstanceInfo actualizado (ya no es
  "safe to expose without authentication").
- `panel/src/integration.test.ts`: test reescrito como regresion — aserta
  ausencia de panelUrl/license/usage/whiteLabel/email_from_name/website_url
  en la respuesta sin sesion.

# Verificacion

- `bun test src/integration.test.ts` → 6 pass.
- Regresion en vivo contra instancia desechable con el payload original del
  atacante: respuesta 200 sin panelUrl ni campos sensibles.
