---
title: NAME
description: assistant-llm-providers.md — Catálogo de providers LLM del asistente AI-First (CW-150): cadena de fallback ordenada por el owner (Groq → SiliconFlow → Cerebras → Gemini → OpenRouter → DeepSeek → HuggingFace, Ollama local siempre último), env contract por provider, probe `bun run test:providers`, y tutorial para conseguir cada API key gratis.
audience: developer
tags: [man, pages, assistant, llm, providers, fallback, cw-150]
last_verified: 2026-10-04
status: draft
---
# NAME

assistant-llm-providers — Catálogo de providers LLM y cadena de fallback del
asistente AI-First del sitio (CW-150). Reemplaza al JSON legacy
`ASSISTANT_LLM_PROVIDERS` como mecanismo principal de configuración.

# SYNOPSIS

```bash
# Configurar keys (local: assistant/.env, gitignored; prod: systemd unit)
ASSISTANT_LLM_GROQ_API_KEY=<key>           # 1º en la cadena
ASSISTANT_LLM_SILICONFLOW_API_KEY=<key>    # 2º (fallback)
# ...el resto del catálogo se une SOLO si tiene key configurada

# Probe real contra cada provider configurado (red real, keys nunca impresas):
cd assistant && bun run test:providers
```

# DESCRIPTION

`buildLlmChain()` (`assistant/src/config.ts`) arma la cadena de fallback en
`config.llmProviders` desde el catálogo `LLM_PROVIDER_CATALOG`:

1. **Solo entran providers con `<PREFIX>_API_KEY` seteada.** Sin key → el
   provider se salta silencioso (todo OFF por default, house rule).
2. **El orden del catálogo ES el orden de fallback** (decisión del owner):

   | # | Provider | Env prefix | Endpoint default | Model default (free) |
   |---|---|---|---|---|
   | 1 | Groq | `ASSISTANT_LLM_GROQ` | `https://api.groq.com/openai/v1` | `openai/gpt-oss-20b` |
   | 2 | SiliconFlow | `ASSISTANT_LLM_SILICONFLOW` | `https://api.siliconflow.com/v1` | `Qwen/Qwen2.5-7B-Instruct` |
   | 3 | Cerebras | `ASSISTANT_LLM_CEREBRAS` | `https://api.cerebras.ai/v1` | `llama3.1-8b` |
   | 4 | Gemini | `ASSISTANT_LLM_GEMINI` | `https://generativelanguage.googleapis.com/v1beta/openai` | `gemini-2.5-flash` |
   | 5 | OpenRouter | `ASSISTANT_LLM_OPENROUTER` | `https://openrouter.ai/api/v1` | `meta-llama/llama-3.1-8b-instruct:free` |
   | 6 | DeepSeek | `ASSISTANT_LLM_DEEPSEEK` | `https://api.deepseek.com/v1` | `deepseek-chat` |
   | 7 | HuggingFace | `ASSISTANT_LLM_HUGGINGFACE` | `https://router.huggingface.co/v1` | _(vacío: `<PREFIX>_MODEL` obligatorio)_ |

3. **Ollama local siempre último** (`ASSISTANT_LLM_OLLAMA_ENABLED=true`,
   default OFF; endpoint `ASSISTANT_LLM_OLLAMA_ENDPOINT` ||
   `OLLAMA_BASE_URL` || `http://192.168.200.2:11435`, model default `qwen3:8b`).
4. **Legacy**: entries JSON de `ASSISTANT_LLM_PROVIDERS` se agregan DESPUÉS
   del catálogo (escape hatch, `parseProviderChain` se mantiene).

Variables por provider: `<PREFIX>_API_KEY` (requerida), `<PREFIX>_MODEL`,
`<PREFIX>_ENDPOINT`, `<PREFIX>_TIMEOUT_MS`. Tunables compartidos:
`ASSISTANT_LLM_TIMEOUT_MS` (30s), `ASSISTANT_LLM_TEMPERATURE` (0.4),
`ASSISTANT_LLM_MAX_TOKENS` (800), `ASSISTANT_LLM_GLOBAL_TIMEOUT_MS` (90s).

## Defaults verificados con las keys reales del owner (2026-10-04)

- **Groq**: `llama-3.1-8b-instant` (el default pedido originalmente) está
  **retirado** → 404 `model_not_found`. La key del owner expone gpt-oss-20b /
  gpt-oss-120b / qwen3.8-27b; `openai/gpt-oss-20b` responde JSON mode
  confiable y rápido (~0.4s). `gpt-oss-120b` falla `json_validate` con el
  prompt del orquestador. Override disponible vía `ASSISTANT_LLM_GROQ_MODEL`.
- **SiliconFlow**: la key del owner es de la **plataforma internacional**:
  `api.siliconflow.cn` la rechaza (30014 "Token is invalid"),
  `api.siliconflow.com` la acepta. OJO: keys `.cn` y `.com` NO son
  intercambiables — el endpoint default es `.com`. Además la cuenta del
  owner tiene saldo ¥0 al 2026-10-04: la key autentica bien pero todo chat
  devuelve 402 (30001 "balance insufficient") hasta recargar crédito
  (el signup da ¥14 gratis; se consumieron).
- En producción, Groq es primario y SiliconFlow queda de respaldo listo
  para cuando la cuenta tenga saldo; con Groq caído y SiliconFlow sin
  saldo la cadena se agota y el chat degrada elegante (componente `vacio`).

## Dónde conseguir cada key gratis (tutorial del owner)

| # | Provider | Consola | Notas |
|---|----------|---------|-------|
| 1 | Groq | https://console.groq.com/keys | Tier gratis generoso (registrándote con GitHub/Google). Modelos gratis rotan: verificar con el probe. |
| 2 | SiliconFlow | https://cloud.siliconflow.com | Registro da ¥14 de crédito. Elegir la plataforma internacional (`.com`) si se configura el endpoint `.com`. |
| 3 | Cerebras | https://cloud.cerebras.ai | Free trial: $5 USD de crédito inicial, luego pago (ya no da 1M tokens/día gratis). Key desde la consola. |
| 4 | Gemini | https://aistudio.google.com/apikey | Gratis sin tarjeta, cuota diaria generosa. |
| 5 | OpenRouter | https://openrouter.ai/keys | Crear key; usar modelos etiquetados `:free`. |
| 6 | DeepSeek | https://platform.deepseek.com/api_keys | Saldo inicial pequeño; revisar precios. |
| 7 | HuggingFace | https://huggingface.co/settings/tokens | Token tipo "Inference"; `<PREFIX>_MODEL` obligatorio (ej. `meta-llama/Llama-3.1-8B-Instruct`). |
| — | Ollama | _(local)_ | Sin key; requiere `ASSISTANT_LLM_OLLAMA_ENABLED=true` y el endpoint alcanzable. |

## Probe

`bun run test:providers` (`assistant/scripts/test-providers.ts`) manda un
request mínimo por provider configurado (prompt que menciona JSON — los
providers estrictos como Groq rechazan `response_format: json_object` sin la
palabra "json" en los messages) y reporta ok/fail + latencia. Lista también
los providers del catálogo saltados por falta de key. Exit 0 = todos los
configurados respondieron. Hace red real; las keys nunca se imprimen.

# FILES

- `assistant/src/config.ts` — `LLM_PROVIDER_CATALOG`, `buildLlmChain()`
- `assistant/src/llm.ts` — `callOpenAiCompatible`, `callOllama` (cascada)
- `assistant/scripts/test-providers.ts` — el probe
- `assistant/.env.example` — contrato de env con placeholders
- `panel/docs/man-pages/assistant-deploy.md` — dónde van las keys en prod

# SEE ALSO

- [assistant-deploy.ts](assistant-deploy.md)
- [assistant-orchestrator.ts](assistant-orchestrator.md)
- [assistant-indexer.ts](assistant-indexer.md)

---

Project: Comway site (comway-FINAL)
Author: Reteia Team
License: MIT
