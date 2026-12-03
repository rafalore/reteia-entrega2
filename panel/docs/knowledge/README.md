---
title: Knowledge Base + Prompt Factory
description: Este módulo garantiza que los prompts del sistema nunca estén "mal": se construyen desde una Knowledge Base (KB) de marca única por empresa, alimentada por…
audience: user
tags: [knowledge, readme, base, prompt, factory]
last_verified: 2026-10-21 (pendiente re-verificación)
status: draft
---
> [!INFO]
> Módulo **Knowledge Base + Prompt Factory**: prompts de marca construidos desde fuentes reales, nunca escritos "a mano y mal".

# 🧠 Knowledge Base + Prompt Factory

Este módulo garantiza que los prompts del sistema nunca estén "mal": se construyen desde una **Knowledge Base (KB) de marca única por empresa**, alimentada por fuentes reales (sitio web, PDF/DOCX, wizard de preguntas, posts propios), se validan con generación de prueba antes de activarse y tienen versionado completo con rollback.

La KB es la **única fuente de verdad** de la marca: identidad, audiencia, tono, diferenciadores, glosario, frases prohibidas, claims permitidos y estilo visual. Todo prompt generado se construye inyectando ese contexto en una plantilla específica por ámbito.

---

## El flujo en 4 pasos

```
Fuentes (web crawl | PDF/DOCX | wizard Q&A | posts propios)
  → Paso 1: knowledge_sources (texto extraído por fuente)
  → Paso 2: Extractor LLM → brand_knowledge_base (revisión humana, [COMPLETAR])
  → Paso 3: Prompt Factory (21 ámbitos) → prompt_versions (borradores)
  → Paso 4: Validación (score + checklist) → aprobación humana → activación
```

1. **Fuentes** — cargá el conocimiento crudo: crawl multi-página del sitio web, upload de PDF/DOCX, pares pregunta/respuesta del wizard y posts ya publicados.
2. **Revisar conocimiento** — la IA consolida todas las fuentes en la KB estructurada. Revisá y completá los placeholders `[COMPLETAR]`; nada se activa sin aprobación humana.
3. **Generar prompts** — elegí los ámbitos (maestros, redes, blog, ads, inbox, video, newsletter) y obtené un prompt por ámbito, guardado como versión borrador.
4. **Validar y activar** — probá cada prompt (la IA genera 2 muestras y las scorea contra la KB), revisá el checklist, activá la versión y, si algo falla, hacé rollback o compará versiones con diff.

---

## Dónde vive en la UI

- Wizard completo: **`/admin/knowledge`** (4 pasos con navegación por anclas).
- Relacionado: los prompts maestros tradicionales siguen en `/admin/prompts` (ver [[prompts]]).

---

## Documentos

- [[knowledge/USER_GUIDE|Guía de usuario]] — paso a paso para usuarios no técnicos.
- [[knowledge/API|API]] — contrato REST completo (`/admin/api/knowledge/*`).
- [[knowledge/DATABASE|Base de datos]] — tablas `knowledge_sources`, `brand_knowledge_base`, `prompt_versions`.

## Especificación y código

- Workflow spec: `docs/workflows/WORKFLOW_KB_PROMPT_FACTORY.md`.
- Código: `src/knowledge/{ingest,extract,prompt-factory,validate,versions,routes,views}.ts` (+ tests `.test.ts`).
