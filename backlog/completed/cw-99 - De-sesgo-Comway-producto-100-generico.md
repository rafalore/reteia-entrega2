---
id: CW-99
title: De-sesgo Comway — producto 100% genérico y configurable por tenant
status: Done
assignee: []
created_date: '2026-09-17 01:30'
updated_date: '2026-09-17 01:30'
labels:
  - prompts
  - product
  - multi-tenant
milestone: in-progress
dependencies:
  - CW-97
ordinal: 98000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Regla de oro del owner: "reteia es para todo tipo de empresa. Saca el sesgo de comway y sus actividades en los prompts, caracteristicas, especificaciones. 100% personalizable por cualquier tipo, rol, ambito de empresa via config de tenant. NO tocar tenant-seed/creds/integración legítimos de comway (son datos, no sesgo)."

Sweep sistemático de toda la superficie del producto (panel/src no-test, scripts/migrate.ts, landing reteia ES/EN). Prompts de sistema ya estaban limpios post-CW-95/97 (verificados de nuevo: sin asunciones de rubro).

**Sesgo encontrado y corregido:**

1. **Catálogo de hashtags (hashtags.ts `seedDefaultHashtags`)** — branded 'comway'/'comwaytecnologia', niche telco (fibraoptica, internetdedicado, iotindustrial, telecomunicaciones, redesindustriales, 5g, conectividad, datacenter, seguridadelectronica) y location AR/PY hardcodeados. → Seed 100% genérico (marketingdigital, inteligenciaartificial, transformaciondigital, socialmedia, emprendimiento, negocios, branding + community/trending neutros), sin sección branded ni location. Commit 03a27ca. Tests hashtags.test.ts actualizados a tags neutras.

2. **Categorías de contenido (views.ts `categoryOptions`)** — presets "Internet Dedicado" / "Obras Telco" / "IoT" / "Desarrollo Web". → Genéricas: General, Producto / Servicio, Empresa / Cultura, Sector / Tendencias, Educación, IA (default 'general'; se agregó la opción 'general' que faltaba pese a usarse). Commit a323a5a.

3. **Seed `socialcore_kit_master` (migrate.ts:2785)** — "Preferí sujetos técnicos abstractos: data centers, fibra óptica, diagramas de red...". → "Preferí sujetos abstractos coherentes con la actividad de {{company_name}}: espacios de trabajo, productos o servicios, diagramas conceptuales, dashboards, elementos de marca." Commit bbd3ded + UPDATE en DB producción (dump previo `~/backups/predump-socialcore-kit-master-cw99-20260916-2220.txt`, SQL en `~/backups/update-socialcore-kit-master-cw99-20260917.sql`).

4. **Placeholders/ejemplos telco en UI** (commit 060a9c9) — seo-views.ts:107, research-views.ts:73, views.ts ×13 (instrucciones de edición de imagen, keywords/target de competidores y generación, query de listening "@comway OR #domotica", títulos "Lanzamiento WiFi 7" / "Disparar campana WiFi 7", keyword "fibra", utm_term "fibra_optica", utm_base_url comway.com, form de hashtag "fibraoptica"), llm.ts doc-comments ×3, wizards: ads-onboarding (audiencia "fibra óptica, Argentina"), bluesky/telegram ("Comway Panel" → "Mi Empresa"), youtube ("sin salir de Comway" → "sin salir de la plataforma"). Todos reemplazados por ejemplos neutros.

5. **Heurísticas social-intel** — predictor.ts `highPerfTopics` con temas telco/infra (5g, iot, datacenter, redes...) → términos de engagement genéricos (lanzamiento, novedad, oferta, guía, tutorial, tendencia, consejo, caso de éxito, comparativa, evento); creative-rank.ts bucket 'redes_telecom' → 'tecnologia'. Commit 060a9c9.

**No es sesgo (dejado intacto):** aliases de modelos Ollama (comway-default, comway-fast, comway-guard — infra del deployment), vendor 'comway' en MCP serverInfo, headers de copyright, email info@comway.com.ar en la landing (contacto comercial del vendor), fixtures de tests con Comway/telco (simulan datos de tenant), contratos FROZEN 1.0.0 con SgChat, tenant-seed/creds/integración legítimos de Comway.

**Deuda estructural documentada (backlog):** hashtag_bank es global (sin tenant_id) — los tags de un tenant se sugieren a todos; branded tags deberían derivarse de brand config y el banco ser multi-tenant. predictor topicFactor: reemplazar lista fija por temas aprendidos del histórico propio del tenant.

Verificación: suite completa 1746 pass / 0 fail, tsc 0 errores. Sweep final grep: 0 coincidencias telco en src no-test.
<!-- SECTION:DESCRIPTION:END -->
