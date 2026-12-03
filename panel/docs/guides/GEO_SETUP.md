---
title: Configurar GEO (Generative Engine Optimization)
description: Guía para activar el optimizador GEO de Reteia, basado en E-GEO.
audience: user
tags: [guides, geo, configurar, generative, engine, optimization]
last_verified: 2026-11-12
status: draft
---
# 🎯 Configurar GEO (Generative Engine Optimization)

Guía para activar el optimizador GEO de Reteia, basado en [E-GEO](https://github.com/mverab/eGEOagents).

> [!TIP]
> Después de instalar, revisá el estado del optimizador desde el panel antes de optimizar tu primer post: te muestra si E-GEO quedó bien detectado o falta algo.

## Qué hace

El optimizador GEO mejora posts y artículos para que sean citados por motores de búsqueda con IA como ChatGPT, Perplexity, Gemini, Claude y Google AI Overviews.

## Requisitos previos

- Python 3.9+ instalado.
- `pip` disponible.
- Acceso SSH al servidor de Reteia.

## Instalación

### 1. Instalar E-GEO

```bash
# Opción A: con pip local (user space)
pip install --user --break-system-packages -e git+https://github.com/mverab/eGEOagents.git#egg=egeo

# Opción B: clonar e instalar editable
git clone https://github.com/mverab/eGEOagents.git /opt/eGEOagents
pip install --user --break-system-packages -e /opt/eGEOagents
```

### 2. Verificar instalación

```bash
which egeo
egeo --version
```

### 3. Configurar API key (producción)

E-GEO usa modelos OpenAI por defecto (`gpt-4o`). Configurá la key:

```bash
export OPENAI_API_KEY=sk-...
```

Para persistir, agregala al archivo de environment de Reteia (`.env` o systemd service).

### 4. Modo mock (sin API key)

Para pruebas sin gastar tokens, activá el modo mock:

```bash
GEO_EVAL_MOCK=1 egeo optimize input.md --out-dir ./geo-output --json
```

En el panel, marcá la casilla **Modo mock** al optimizar.

## Uso en el panel

1. Andá a **Crear → Posicionamiento en IA** (`/admin/geo`).
2. Pegá el texto o markdown a optimizar.
3. Opcional: indicá la query de referencia y tipo de schema.
4. Presioná **Optimizar con GEO**.
5. Revisá el score, rank simulado, texto optimizado y schema JSON-LD.

## Solución de problemas

| Error | Solución |
|---|---|
| "E-GEO CLI no encontrado" | Reinstalá con pip y verificá que `egeo` esté en PATH. |
| "No API key provided" | Configurá `OPENAI_API_KEY` o usá modo mock. |
| Resultados pobres | Mejorá la query de referencia o usá un modelo más grande. |

## Véase también

- [GENERATE_CONTENT](/admin/docs/guides/GENERATE_CONTENT.md) — crear posts.
- [BLOG_MANAGER](/admin/docs/guides/BLOG_MANAGER.md) — gestionar artículos.
- [SEO_ASSISTANT](/admin/docs/guides/SEO_ASSISTANT.md) — análisis SEO tradicional.
