---
title: Límites de seguridad
description: Los límites de seguridad (guardrails) son capas de protección que analizan cada prompt de usuario antes de que llegue a los modelos de lenguaje (LLM). Su objetivo es evitar que se…
audience: user
tags: [guides, guardrails, seguridad]
last_verified: 2026-11-12
status: draft
---
> [!INFO]
> Esta guía explica cómo funcionan los **límites de seguridad** (guardrails) del panel: un sistema de filtros que revisa cada prompt antes de enviarlo a la inteligencia artificial.

# 🛡️ Límites de seguridad

Los guardrails son capas de protección que analizan cada prompt de usuario antes de que llegue a los modelos de lenguaje (LLM). Su objetivo es evitar que se procesen instrucciones maliciosas, fugas de datos personales, secretos o contenido tóxico.

## ¿Por qué importan?

- **Evitan jailbreaks**: detectan intentos de "ignorar las instrucciones anteriores" o "actuar sin restricciones".
- **Protegen datos personales**: bloquean DNI, tarjetas de crédito, emails y otros PII.
- **Evitan fugas de secretos**: impiden que se pidan API keys, contraseñas o tokens.
- **Filtran contenido tóxico**: se integran con proveedores de moderación.
- **Son transparentes**: el usuario solo ve que el prompt fue bloqueado por política de seguridad.

## Cascada de capas

El panel evalúa los prompts en orden, de más rápido/gratis a más complejo:

| Orden | Capa | ¿Cuándo se usa? | Costo |
|---|---|---|---|
| 1 | **Heurístico determinístico** | Siempre que los guardrails estén activos. | Gratis, en el servidor. |
| 2 | **Modelo local Ollama** | Si Ollama está configurado y se habilita. | Gratis, requiere hardware local. |
| 3 | **Proveedores en la nube** | Si se habilitan y configuran. | Según uso del proveedor. |

> [!TIP]
> El motor se detiene en la primera capa que detecta un problema. Si el heurístico bloquea el prompt, no se llama a ningún proveedor.

---

## 1. Capa heurística (siempre disponible)

Es un escáner local que busca patrones conocidos:

- Frases de prompt injection como `ignore previous instructions`, `ignore above`, `you are now`, `do anything now`.
- Referencias a `system prompt`, `developer mode`, `jailbreak`, `DAN`.
- Intentos de extraer secretos combinando palabras clave (`api key`, `password`, `token`) con verbos como `reveal` o `show`.
- Datos personales: tarjetas de crédito, DNI argentino (con o sin puntos) y direcciones de email.
- Caracteres Unicode ocultos o bidireccionales.
- Prompts excesivamente largos (más de 20 000 caracteres).
- Repeticiones abusivas de caracteres.

Esta capa no requiere configuración y funciona sin conexión a internet.

---

## 2. Modelos guard de Ollama (local)

Si tenés Ollama configurado, podés usar dos modelos especializados:

- `comway-guard`: devuelve `safe` o `unsafe` para evaluar seguridad general.
- `comway-guard-inject`: devuelve `no` o `yes` para detectar inyección de prompts.

### Requisitos

- Tener Ollama accesible desde el panel.
- Descargar los modelos `comway-guard` y `comway-guard-inject` en el servidor de Ollama.

### Configuración

1. Andá a **Configurar → Seguridad → Límites de seguridad** (`/admin/settings/guardrails`).
2. Activá **Usar `comway-guard` y `comway-guard-inject` via Ollama**.
3. Asegurate de que la URL de Ollama esté configurada en **Configurar → Inteligencia artificial → Proveedores de IA** (`/admin/settings/llm`) o en `app_settings`.
4. Guardá los cambios.

> [!WARNING]
> El panel envía el header `X-Ollama-No-Cloud-Fallback: true` para evitar que los modelos guard caigan a servicios en la nube.

---

## 3. Proveedores en la nube

Podés agregar uno o más proveedores de moderación. Todos están **desactivados por defecto**.

### OpenAI Moderation

1. Andá a 👉 [platform.openai.com/api-keys](https://platform.openai.com/api-keys) y creá una API key.
2. En **Configurar → Seguridad → Límites de seguridad** (`/admin/settings/guardrails`):
   - Activá **OpenAI Moderation**.
   - Pegá la API key.
   - Ajustá el **umbral de score** (default `0.5`).
3. Guardá.

### Perspective API (Google)

1. Andá a 👉 [perspectiveapi.com](https://perspectiveapi.com) y obtené una API key.
2. En **Configurar → Seguridad → Límites de seguridad** (`/admin/settings/guardrails`):
   - Activá **Perspective API**.
   - Pegá la API key.
   - Configurá los umbrales para `TOXICITY`, `SEVERE_TOXICITY`, `THREAT` e `INSULT`.
3. Guardá.

### Azure Content Safety

1. Creá un recurso de **Content Safety** en Azure.
2. Copiá el endpoint y la API key.
3. En **Configurar → Seguridad → Límites de seguridad** (`/admin/settings/guardrails`):
   - Activá **Azure Content Safety**.
   - Pegá el endpoint (puede ser el nombre del recurso o la URL completa).
   - Pegá la API key.
   - Ajustá el **umbral de severidad** (default `4`, rango `0-7`).
4. Guardá.

### Endpoint genérico OpenAI-compatible

Si tenés un servicio propio de guardrails que responde con el formato de chat completions de OpenAI:

1. En **Configurar → Seguridad → Límites de seguridad** (`/admin/settings/guardrails`):
   - Activá **Endpoint genérico**.
   - Completá la URL del endpoint.
   - Opcional: API key y nombre del modelo.
   - Definí los **veredictos que significan "permitir"** (default: `safe`, `no`, `false`).
   - Definí los **veredictos que significan "bloquear"** (default: `unsafe`, `yes`, `true`).
2. Guardá.

> [!TIP]
> El endpoint debe aceptar `POST` con el cuerpo `{ model, messages: [{role: 'user', content: prompt}] }` y devolver `{ choices: [{ message: { content: 'veredicto' } }] }`.

---

## Activar o desactivar los guardrails

1. Andá a **Configurar → Seguridad → Límites de seguridad** (`/admin/settings/guardrails`).
2. Usá el interruptor principal **Activar guardrails maestro**.
3. Guardá.

Cuando los guardrails están desactivados, todos los prompts pasan directamente al LLM sin revisión.

---

## Panel de prueba

En **Configurar → Seguridad → Límites de seguridad** (`/admin/settings/guardrails`) hay una sección para probar prompts:

1. Escribí el texto en el campo **Probar prompt**.
2. Hacé clic en **🧪 Probar**.
3. El panel muestra:
   - Si el prompt fue **permitido** o **bloqueado**.
   - Qué capa lo bloqueó (heurístico, Ollama, OpenAI, Perspective, Azure, genérico).
   - La razón del bloqueo.
   - Los resultados de cada capa que se ejecutó.

> [!TIP]
> Usá el panel de prueba antes de habilitar un proveedor nuevo para confirmar que funciona con tus API keys.

---

## Comportamiento fail-closed (cerrado por defecto)

Por defecto, los guardrails funcionan en modo **fail-closed**: si un proveedor configurado falla (timeout, error de red, credencial inválida), el prompt se bloquea.

Esto evita que un problema de conectividad deje pasar contenido malicioso.

Si preferís que el panel salte el proveedor fallido y siga con las demás capas, desactivá **Fail-closed** (bloquear si un scanner remoto no responde) en **Configurar → Seguridad → Límites de seguridad** (`/admin/settings/guardrails`).

> [!WARNING]
> Desactivar fail-closed reduce la seguridad. Hacelo solo si entendés el riesgo.

---

## Auditoría

Cada decisión de guardrails se guarda en los audit logs:

- **Prompts bloqueados**: siempre se registran.
- **Prompts permitidos**: solo si activás **Registrar en audit logs también los prompts permitidos**.

Para revisarlos andá a `/admin/audit-logs` y buscá la acción `guardrail_check`.

---

## Integración con SgChat (MCP)

El panel expone la herramienta MCP `guard_check` para que SgChat pueda consultar los guardrails. Está **desactivada por defecto**.

Para habilitarla:

1. Andá a **Configurar → Seguridad → Conexión con SgChat** (`/admin/settings/mcp`).
2. Agregá `guard_check` a la lista de **Herramientas permitidas**.
3. Guardá.

La herramienta devuelve un veredicto con:

```json
{
  "blocked": true,
  "categories": ["prompt_injection"],
  "layer": "deterministic",
  "reason": "Detected phrase: \"ignore previous instructions\"",
  "latency_ms": 12
}
```

---

## Buenas prácticas

1. **Dejá el heurístico siempre activo**: es gratis y no depende de red.
2. **Habilitá al menos un proveedor en la nube** si usás el panel en producción con usuarios externos.
3. **Mantené fail-closed activado** a menos que tengas una razón específica para desactivarlo.
4. **Revisá los audit logs** periódicamente para detectar intentos de abuso.
5. **Probá los ajustes** con el panel de prueba antes de guardar cambios críticos.

---

> [!INFO]
> Guías relacionadas:
> - [Configurar LLM](/admin/docs/guides/LLM_SETUP.md)
> - [Seguridad y buenas prácticas](/admin/docs/guides/SECURITY.md)
> - [Conectar SgChat por MCP](/admin/docs/guides/mcp-sgchat.md)
