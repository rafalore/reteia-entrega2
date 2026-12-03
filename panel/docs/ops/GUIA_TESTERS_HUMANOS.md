---
title: Guion de validación con testers humanos (cw-52 / cw-67)
description: Sesiones scriptadas para testers no técnicos — panel Reteia, wizard First Run, docs públicas y landing. Incluye planilla de feedback y criterio de cierre.
audience: internal
tags: [testing, human, cw-52, cw-67, e2e]
last_verified: 2026-09-22
status: draft
---

# Guion de validación con testers humanos (cw-52 / cw-67)

Guion listo para ejecutar con 1–3 testers **no técnicos**. Cada sesión dura
20–30 minutos. El tester piensa en voz alta; quien conduce anota.

**Entorno:** `https://reteia.comway.com.ar:27443` (staging/prod) y
`https://comway.com.ar/reteia/` (landing).

**Regla de oro:** no ayudar. Si el tester se traba, anotar *dónde* se trabó;
solo intervenir si abandona la tarea.

---

## Sesión A — Community Manager (cw-67, persona 1)

**Contexto:** "Trabajás comercializando una empresa. Tu jefe te dio acceso a
este panel y te pidió que dejes todo listo para empezar."

1. **First Run (corazón del sistema):** entrá a `/admin/onboarding` y completá
   el alta con los datos de muestra que te dé el conductor. Al terminar,
   el sistema tiene que quedar funcionando con lo mínimo.
   - ✅ Pasa si: llega al resumen "Tu sistema ya está funcionando" sin ayuda.
   - 📝 Anotar: en qué paso dudó, si entendió que los extras (redes/ads/email/CRM) son opt-in y estaban apagados.
2. **Docs + chatbot:** abrí `/docs/`, buscá "cómo conectar un CRM" y hacé una
   pregunta al chatbot de abajo.
   - ✅ Pasa si: encuentra la guía y el chatbot responde con link "Leer más".
   - 📝 Feedback 👍/👎 en la página y en la respuesta del bot.
3. **Bandeja HITL:** si hay un borrador pendiente, aprobalo o rechazalo.
   - ✅ Pasa si: entiende qué está aprobando y qué pasa después.

## Sesión B — Dueño de agencia (cw-67, persona 2)

**Contexto:** "Tenés una agencia y querés ver si este sistema te sirve para
gestionar clientes."

1. Activá **un solo** servicio extra desde el resumen del First Run (ej. CRM).
   - ✅ Pasa si: descubre el botón "Configurar" del extra sin ayuda.
2. **Docs pública sin login (navegador incógnito):** entrá a `/docs/` y
   buscá "precios" o "planes".
   - ✅ Pasa si: la búsqueda devuelve resultados útiles y el 👍/👎 está visible.
3. **Centro de activación:** entrá a `/admin/activation` y verificá que el
   estado mostrado coincida con lo que activó en el punto 1.
   - ✅ Pasa si: el chip ✅/⏸️ refleja la realidad.

## Sesión C — Desarrollador/integrador (cw-67, persona 3)

1. **Ingest M2M:** con la API key de prueba, hacé `POST /api/v1/crm/leads/ingest`
   (ejemplo curl en la guía `CRM_GENERICO_MCP.md`). Repetí el mismo
   `external_id` dos veces.
   - ✅ Pasa si: primera 202 `queued:true`, segunda 200 `duplicate:true`.
2. **Docs privadas:** entrá a `/admin/docs` y verificá que haya al menos una
   doc internal que NO aparezca en `/docs/` pública (filtrado por
   `audience: public`).
   - ✅ Pasa si: no filtra nada internal en lo público.
3. **Deep links del chatbot:** preguntale al chatbot "¿cómo configuro el
   wizard de email?" y verificá que el link "Leer más" lleve a la doc correcta.

## Sesión D — Pase visual rápido de la landing (cw-52)

- Recorré `https://comway.com.ar/reteia/` y `/reteia/en` en desktop y mobile
  (375px): sección "Probá el producto" (tour de 5 pasos), CTAs, formularios.
- 📝 Anotar: cualquier texto cortado, solapamiento, overflow horizontal o
  botón que no responda.
- ✅ Pasa si: el tour se navega completo con botones y flechas de teclado y
  no hay overflow nuevo a 375px (`scripts/measure-overflow.cjs` lo verifica
  automáticamente en CI).

---

## Planilla de feedback (por tester y sesión)

| # | Tarea | Resultado (✅/❌) | Dónde se trabó | Frase literal del tester | Severidad (baja/media/alta) |
| - | ----- | ---------------- | -------------- | ------------------------ | --------------------------- |

## Criterio de cierre

- cw-52: Sesión D sin defectos **media/alta** abiertos → merge aprobado.
- cw-67: las 3 sesiones completadas + feedback 👍 ≥ 70% por página en el
  dashboard de feedback (`docs-feedback`); página con < 70% positivo genera
  ticket de rewrite y no se cierra cw-67 hasta re-test.
- Los datos de 👍/👎 ya se recolectan en runtime; este guion queda en
  `panel/docs/ops/GUIA_TESTERS_HUMANOS.md` (single source).
