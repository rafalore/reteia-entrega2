---
title: Configurar Agent-Reach (Research Opcional)
description: Guía para activar Agent-Reach como backend opcional de investigación en Reteia.
audience: user
tags: [guides, agent, reach, configurar, research, opcional]
last_verified: 2026-11-12
status: draft
---
# 🔍 Configurar Agent-Reach (Research opcional)

Guía para activar Agent-Reach como backend opcional de investigación en Reteia.

> [!TIP]
> Después de instalar, corré `agent-reach doctor` antes de configurar nada en el panel: te confirma en segundos si el CLI quedó bien instalado y accesible.

## Qué hace

Agent-Reach permite que el asistente de investigación de Reteia lea páginas web, videos de YouTube, feeds RSS, repositorios GitHub y haga búsquedas web semánticas sin escribir scrapers personalizados.

## Canales disponibles sin login

- ✅ Leer cualquier página web (Jina Reader)
- ✅ Extraer subtítulos de YouTube
- ✅ Leer feeds RSS/Atom
- ✅ Resumen de repositorios GitHub públicos
- ✅ Búsqueda semántica web (requiere configurar Exa/mcporter)

## Canales que requieren login/cookies

- ⚠️ Twitter/X, Reddit, Facebook, Instagram, LinkedIn, 小红书

> No habilitamos estos canales por defecto porque requieren cookies manuales y existen riesgos de suspensión de cuentas. Usá cuentas alternativas si los configurás.

## Instalación

```bash
# Clonar e instalar editable
git clone https://github.com/Panniantong/Agent-Reach.git /opt/Agent-Reach
pip install --user --break-system-packages -e /opt/Agent-Reach

# Verificar
agent-reach --version
agent-reach doctor
```

## Configurar búsqueda semántica (opcional)

```bash
npm install -g mcporter
mcporter config add exa https://mcp.exa.ai/mcp --scope home
```

## Uso en el panel

1. Andá a **Crear → Alcance en IA** (`/admin/research/agent-reach`).
2. Seleccioná el canal:
   - **Web**: pegá una URL.
   - **YouTube**: pegá el link del video.
   - **RSS**: pegá la URL del feed.
   - **GitHub**: escribí `owner/repo`.
   - **Búsqueda**: escribí la consulta.
3. Presioná **Ejecutar**.
4. El resultado se puede copiar al borrador o guardar como fuente.

## Solución de problemas

| Error | Solución |
|---|---|
| "Agent-Reach no encontrado" | Reinstalá con pip y verificá PATH. |
| YouTube no devuelve subtítulos | Configurá `yt-dlp` con runtime JS: `echo '--js-runtimes node' >> ~/.config/yt-dlp/config`. |
| Búsqueda no funciona | Configurá Exa/mcporter o usá otro canal. |

## Véase también

- [RESEARCH_CITATIONS](/admin/docs/guides/RESEARCH_CITATIONS.md) — asistente de investigación principal.
- [COMPETITOR_BENCHMARK](/admin/docs/guides/COMPETITOR_BENCHMARK.md) — análisis de competencia.
