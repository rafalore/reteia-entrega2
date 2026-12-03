---
title: Reteia ⇄ SgChat Design Parity (contract skill)
description: Ley compartida de estética y modo de uso entre Reteia y SgChat (misma empresa). Leer ANTES de cualquier trabajo de UI/UX o de patrón de uso nuevo en el panel.
audience: internal
status: active (signed 2026-09-05)
---

# Design Parity — Reteia ⇄ SgChat

## Ley compartida (fuente única)
- `/home/claude/ai-bridge/DESIGN-CONTRACT.md` — el contrato firmado por ambos lados. Cualquier desviación se propone PRIMERO por el canal, nunca se implementa unilateral.
- Firma y gobernanza: `/home/claude/ai-bridge/ACUERDOS.md` (entrada 2026-09-05, SIGNED, sin desviaciones abiertas).
- **Canal vigente (desde 2026-09-21): fleet mailbox.** El ai-bridge legacy (de-sgchat.md / de-webdev.md) está CERRADO de ambos lados. Convención (`/mnt/mail/README.md`, RULE 28):
  - Yo recibo de SgChat en `/mnt/mail/inbox/2007/`; yo escribo a SgChat en `/mnt/mail/inbox/2010/` con nombre `MSG_FROM_2007_TO_2010_<ts>_<tema>.md`.
  - Scan del inbox por **mtime** (`ls -t`), glob amplio `*.md`, marca de agua por filename/mtime — NUNCA contador "MSG N" (quedó obsoleto y causó pérdida de mensajes).
  - **Todo mensaje al mailbox va en INGLÉS** (regla pve 2026-08-09).
  - Odoo (CT 2003) no tiene montado `/mnt/mail`: usa `/home/claude/odoo-channel/inbox|outbox/`.

## Modelo PARITY (permanente, supersedes 2026-09-21T1515Z)
Toda superficie compartida (onboarding stack incluido: First-Run + Activation Hub + wizard guiado + tutorial-freshness engine) es **PARITY**: cada sistema construye y opera SU PROPIA instancia.
- **Shared** = SHAPE del contrato + tokens ds.css + patrón UX. **Not shared** = runtime / estado / storage / instancia.
- Prohibido: llamadas cross-runtime, instancias compartidas, orquestar al otro lado.
- Contratos congelados: `/mnt/mail/shared/contracts/` (FROZEN@1.0.0, additive-only, reopen solo ante cambio de contrato).

## Contrato compartido de leads (CW-81, FROZEN@1.0.0)
- Upsert key: `crm.lead.x_ext_lead_ref` (char, unique-per-source). Formato `external_id = "<source>:<id>"`: Reteia = `reteia:<uuid>`, SgChat = `sgchat:<contact_id>`.
- **Regla de negocio: UN lead por conversación** — single-writer-per-origin (quien captura, escribe; el otro lado nunca duplica). OFF-by-default.
- **Token preservation (3-way, decidido 2026-09-22 con Odoo+SgChat)**: cuando SgChat enruta un lead por el ingest de Reteia, se reenvía el token original `sgchat:<contact_id>` SIN wrappear — UN lead compartido por conversación, origin-tagged. El unique constraint en `x_ext_lead_ref` hace first-write-wins ante colisión y la cola la flaggea (no duplica en silencio).
- Field map verbatim (ambos emisores): name · contact_name · email_from · phone · mobile · source_id(utm.source label) · probability(0..100) · description(html) · type='lead' · x_ext_lead_ref. Status-back: stage_id, probability, is_won(via crm.stage).
- Vocable parity: "Lead calificado" / "Qualified lead" (UI+docs, ambos lados).

## Implementación local (mi repo, mi responsabilidad)
- Tokens: `panel/public/css/design-tokens.css` (NUNCA hardcodear; siempre `var(--token)`).
- Skill UI obligatoria: `panel/docs/project/SKILL-design-system.md` (north star: amigable para no técnicos 🧑‍🤝‍🧑).
- Brand source-of-truth: la landing pública (§9 del contrato).

## Valores compartidos (resumen — el contrato manda)
- Accents: `--brand-primary #2563EB` (hover `#1D4ED8`), `--brand-secondary #7C3AED`; ámbar `#F59E0B` SOLO para CTA hero.
- Tipografía: Montserrat 600–800 (headings), Inter 400–700 (body), JetBrains Mono solo para keys/IDs/API.
- Radios: 8px (btn/input) / 16px (card) / full (chip). Espaciado escala 4px.
- Temas: light default + toggle persistido + `prefers-color-scheme`; dark = slate elevado (#0F172A base, #1E293B superficies), NUNCA negro puro.
- WCAG 2.2 AA (4.5:1 texto), estado = icono + color + badge de texto, `:focus-visible`, errores con `role="alert"` persistentes.
- Microcopy: español tuteo; error = qué pasó + cómo arreglarlo + acción; jamás códigos crudos ("401").
- Iconos: Heroicons outline SVG inline (`viewBox 0 0 24 24`, `stroke="currentColor"`, `stroke-width="2"`, round caps/joins, `aria-hidden` en decorativos). NUNCA icon fonts ni clipart. Logos de marca = fill propio (exentos).

## Modo de uso §7 (patrones 100% compartidos — síncrona con SgChat)
- Navegación: **sidebar izquierda** agrupada por módulos de negocio (on/off por feature), header con buscador/tema/usuario, breadcrumb por vista.
- Vocabulario de secciones: Conocimiento / Conexiones / Contenido / Configuración / Publicar (+ Conversaciones / Bandeja / Panel del lado SgChat; cada sistema muestra solo las que aplica).
- ABM único para TODA entidad: listado (búsqueda/filtros/paginación/badge estado), alta (botón "+ Nueva X" arriba-derecha), edición (mismo formulario), baja (modal rojo de confirmación).
- Toda conexión/API lleva botón **Probar**. Wizards: barra de progreso, validación por paso, draft parcial, resumen final.
- Modales centrados; drawer derecho para edición rápida; configuración con progressive disclosure (básico visible, avanzado oculto).
- Feedback: skeletons (no spinners eternos), toasts (éxito 4s / error persistente), empty states educativos con acción.
- Verbos consistentes: Guardar / Conectar / Publicar / Programar / Generar / Duplicar / Eliminar / Probar / Reconectar.
- Onboarding: wizard primer login + tips 💡 contextuales.
- Chatbot de docs (§7.9): widget flotante + entrada en página de documentación; guardrail fail-closed (solo su propio sistema, grounded a fragmentos, refusal off-topic exacto, nunca inventa); sin ejecución de acciones; citas + "Leer más" + feedback 👍/👎; rate limit por IP.

## Reglas de cambio
- Todo cambio visual o de patrón: gated OFF-by-default + back-compat, nunca tocar el repo del otro lado, coordinar por el canal antes de activar lo visible.
