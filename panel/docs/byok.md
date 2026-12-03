---
title: BYOK — Proveedor LLM por tenant
description: Cómo funciona el override de proveedor LLM por tenant (bring your own key), su configuración desde el asistente, el cifrado de la API key, el fallback al proveedor del sistema y las métricas por tenant.
audience: internal
tags: [byok, llm, tenant, seguridad, cw-84]
last_verified: 2026-09-21
status: draft
---
> [!INFO]
> **BYOK** (*bring your own key*): cada empresa (tenant) puede usar **su propia cuenta de IA** —su API key, su modelo, su facturación— en lugar del proveedor configurado por el dueño del sistema. Si el override no está configurado, falla o se desactiva, el panel vuelve automáticamente al proveedor del sistema.

# 🔑 BYOK — Proveedor LLM por tenant (CW-84)

## Qué hace

- **Modelo por tenant**: el tenant elige proveedor (OpenRouter, OpenAI, Anthropic, Gemini, Ollama local o cualquier endpoint compatible con OpenAI) y modelo por defecto (económicos recomendados: `gpt-4o-mini`, `claude-3-5-haiku-latest`, `gemini-2.0-flash`).
- **Override opcional**: queda OFF hasta que el tenant lo activa; sin override, todo sigue exactamente como antes.
- **Fallback automático**: si el proveedor del tenant falla (red, 5xx, timeout), la cascada del router continúa con los proveedores del sistema. Nada se cae.
- **Auto-disable en 401/403**: si el proveedor rechaza la key (inválida, revocada o sin permiso), el override se desactiva solo, se guarda el motivo visible para el tenant y las llamadas siguen con el proveedor del sistema.
- **Métricas**: `llm_provider_usage` cuenta llamadas exitosas por tenant y por proveedor (incluidos los del sistema).

## Configuración (asistente en español)

Ruta: **`/admin/byok`** (permisos `settings.view` / `settings.edit`).

1. **Elegir proveedor** — select con catálogo (`src/byok.ts` → `BYOK_PROVIDERS`) y enlaces oficiales para obtener la API key.
2. **Credenciales** — pegar la API key (campo password), endpoint base y modelo. La key se guarda **encriptada (AES-256-GCM)** y nunca se vuelve a mostrar completa: la UI solo muestra una vista pública enmascarada con los últimos 4 caracteres (`••••••••a1b2`).
3. **Activar y verificar** — al guardar, el panel hace **una llamada real de prueba** al proveedor (timeout por defecto 15 s). Solo se activa si la conexión funciona; si falla, queda deshabilitado con el error en español y la causa. Desde este paso se puede activar/desactivar (toggle ON/OFF con ping previo) y eliminar la configuración.

Las rutas son dedicadas (`GET/POST /admin/byok`, `/admin/byok/toggle`, `/admin/byok/clear` en `src/index.ts`) porque el guardado y el test necesitan el contexto del tenant de la request y feedback visible, que el handler genérico de wizards no puede dar. El formulario del wizard apunta ahí vía el parámetro `formAction` de `renderWizardLayout` (los botones rápidos usan `formaction`, sin formularios anidados).

## Resolución en tiempo de ejecución

`src/tenant.ts` propaga el tenant de la request con `AsyncLocalStorage` (`runWithTenantScope` envuelve cada handler autenticado en `requireAuth`; fuera de una request, ej. background jobs, `getCurrentTenantId()` devuelve `null`).

En `src/llm.ts`:

- `buildRouterConfigFromDb` consulta `getActiveByokRouterEntry()` y, si hay override activo con key desencriptable, **prepone** un provider `{ name: 'byok', priority: -1 }` a la cascada.
- El executor del provider `byok` delega en `executeByokGeneration` (`src/byok.ts`), que soporta las tres familias de API: `/chat/completions` (OpenAI-compatible, Ollama, OpenRouter, custom), `/messages` nativo de Anthropic y `:generateContent` de Gemini. Todas las llamadas pasan por `assertUrlAllowed` (anti-SSRF) y `AbortController` con timeout (60 s en generación; 15 s en el ping del asistente).
- Al completar con éxito, `routeAndGenerate` registra uso con `recordLlmUsage(currentLlmUsageTenantId(), provider.name)`.

`getActiveByokRouterEntry` devuelve `null` (→ proveedor del sistema) cuando: no hay tenant en alcance, no hay config, está deshabilitada, o la key no se puede desencriptar (fail-closed, p. ej. rotación de `PANEL_ENCRYPTION_KEY`).

## Seguridad

- La key se almacena en `tenant_llm_overrides.api_key_encrypted` como `enc:...` (vault de `src/crypto.ts`, misma base que ai-writers) y **nunca** se expone completa: ni por API, ni en pantalla, ni en logs. Las vistas solo reciben `ByokPublicConfig` (máscara de últimos 4).
- Semántica del formulario: `api_key` vacío o igual al sentinel `BYOK_KEY_MASK` = conservar la guardada; `null` = borrar; string = encriptar y reemplazar. El progreso del wizard se guarda con la key reemplazada por la máscara.
- Aislamiento estructural por `tenant_id` (PRIMARY KEY de la fila): un tenant solo puede leer/escribir su propia fila, eventos y contadores.
- Toda mutación queda auditada (`audit` de rbac) y en `byok_events` (enabled/disabled/auth_failed/verified/verification_failed/cleared).

## Tablas (CW-84)

| Tabla | Clave | Uso |
| --- | --- | --- |
| `tenant_llm_overrides` | `tenant_id` PK | provider, key cifrada, base_url, model_default, enabled, verified_at, last_error |
| `byok_events` | `id` + índice `(tenant_id, created_at)` | auditoría del override (auto-disable, verificaciones, toggles) |
| `llm_provider_usage` | `(tenant_id, provider)` PK | contador de llamadas exitosas por tenant/proveedor |

DDL en `scripts/migrate.ts` y espejado en runtime en `src/db.ts`.

## Archivos

- `src/byok.ts` — catálogo, CRUD, vault, ping, executor, resolución, métricas, eventos.
- `src/wizards/byok.ts` — definición del asistente (3 pasos, render custom).
- `src/index.ts` — rutas dedicadas `/admin/byok*`.
- `src/llm.ts` — integración con la cascada del router (override + métricas).
- `src/tenant.ts` — `AsyncLocalStorage` de tenant por request.
- `src/byok.test.ts` — 31 tests unitarios (fetch mockeado, sin red).
