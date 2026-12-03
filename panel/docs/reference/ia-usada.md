---
title: Proveedores de IA en uso
description: Listado generado automáticamente de los proveedores de LLM, imagen y video configurados en el panel.
audience: developer
tags: [ia, proveedores, llm, imagen, video, referencia]
last_verified: 2026-09-04
status: generated
---

# Proveedores de IA en uso

> **Documento generado automáticamente.** No editar a mano: se regenera con
> `bun scripts/update-ai-providers.ts`.

_Fuente: Base de datos: /home/claude/comway-FINAL/panel/database/panel.db_

## Resumen

| Proveedor | Nombre / Endpoint / Modelo | Tipo | Estado | Documentación |
| --------- | -------------------------- | ---- | ------ | ------------- |
| ollama | Ollama local `http://192.168.200.2:11435` `comway-default` | LLM (texto) | Inactivo | [Guía de configuración](../guides/LLM_SETUP.md) |
| openrouter | OpenRouter fallback `google/gemma-4-26b-a4b-it:free` | LLM (texto) | Inactivo | [Guía de configuración](../guides/LLM_SETUP.md) |
| pollinations | Pollinations `flux` | Imagen | Activo (predeterminado) | [Guía de configuración](../guides/IMAGE_AI_SETUP.md) |
| replicate | Replicate HunyuanVideo `tencent/hunyuan-video` | Video | Activo (predeterminado) | [Guía de configuración](../guides/VIDEO_AI_SETUP.md) |

## Ollama (servidor local)

| Parámetro | Valor |
| --------- | ----- |
| URL | `http://192.168.200.2:11435` |
| Modelo de texto | `comway-default` |
| Modelo de embeddings | `bge-m3` |

Ver [guía de configuración de LLM](../guides/LLM_SETUP.md).

## Guías de configuración

- LLM: [LLM_SETUP.md](../guides/LLM_SETUP.md)
- Imagen: [IMAGE_AI_SETUP.md](../guides/IMAGE_AI_SETUP.md)
- Video: [VIDEO_AI_SETUP.md](../guides/VIDEO_AI_SETUP.md)
