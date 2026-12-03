---
title: Investigación Y Citas Automáticas
description: Guía paso a paso para usar el asistente de investigación del Panel IA.
audience: user
tags: [guides, research, citations, investigacion, citas, automaticas]
last_verified: 2026-11-12
status: draft
---
# Investigación y citas automáticas

Guía paso a paso para usar el asistente de investigación del Panel IA.

> [!TIP]
> El asistente agiliza la investigación, pero la responsabilidad editorial sigue siendo tuya: revisá siempre las fuentes citadas antes de publicar.

## 1. ¿Qué hace?

El módulo permite:

- Buscar fuentes web sobre un tema.
- Guardar citas en formato APA o MLA.
- Generar un borrador con marcadores `[citation:N]`.
- Mostrar un panel de fuentes en el editor para insertar citas con un clic.

## 2. Proveedores soportados

| Provider | Tipo | Costo | Notas |
|---|---|---|---|
| SearxNG | Self-hosted | Gratis | Requiere instancia propia. Privado y sin rate limit externo. |
| DuckDuckGo Lite | Web pública | Gratis | Puede rate-limitar o cambiar HTML. |
| Tavily | API REST | Por token | Optimizado para LLMs. https://tavily.com/ |
| SerpAPI | API REST | Por token | Resultados estructurados de Google. https://serpapi.com/ |
| Firecrawl | API REST | Por crédito | Scrapea y devuelve markdown. https://www.firecrawl.dev/ |

Cada cliente paga su propio token: Reteia solo orquesta.

## 3. Configurar proveedores

1. Andá a `/admin/settings/content-providers`.
2. Elegí **Investigación y citas**.
3. Seleccioná el provider por defecto.
4. Completá las credenciales necesarias:
   - **SearxNG**: URL base.
   - **Tavily**: API key.
   - **SerpAPI**: API key.
   - **Firecrawl**: endpoint y API key.
5. Las API keys se cifran en la base de datos.
6. Guardá.

### Enlaces oficiales

- Tavily: https://tavily.com/
- SerpAPI: https://serpapi.com/
- Firecrawl: https://www.firecrawl.dev/
- SearxNG: https://docs.searxng.org/
- DuckDuckGo Lite: https://lite.duckduckgo.com/

## 4. Investigar un tema

1. Abrí el borrador en **Revisar y publicar → Revisar** (`/admin/review/:id`).
2. En el panel **Investigación y citas** escribí la consulta (ej: `tendencias de tu industria en 2026`).
3. Hacé clic en **Investigar**.
4. El sistema busca en el provider por defecto y, si falla, prueba los siguientes en orden.
5. Aparece la lista de fuentes con título, URL y resumen.

## 5. Guardar citas

1. En la lista de resultados, elegí el formato (APA o MLA).
2. Hacé clic en **Citar**.
3. La cita queda vinculada al borrador y aparece en el panel de citas guardadas.
4. Para eliminar una cita, usá el botón ×.

## 6. Generar borrador con citas

1. Después de investigar, hacé clic en **Generar borrador con citas**.
2. El sistema reemplaza el contenido del borrador con un texto que incluye `[citation:1]`, `[citation:2]`, etc.
3. Revisá que las citas correspondan a fuentes confiables y que los datos sean correctos.
4. Editá el texto directamente en el editor WYSIWYG.

## 7. Buenas prácticas

- Siempre verificá las fuentes antes de publicar.
- Preferí SearxNG propio para evitar rate limits y mantener privacidad.
- No generes contenido con citas sobre temas sensibles sin supervisión humana.
- Combiná con el verificador de originalidad para evitar plagio accidental.

## 8. Troubleshooting

| Síntoma | Causa probable | Solución |
|---|---|---|
| No devuelve resultados | Provider no configurado o sin saldo | Revisá credenciales o cambiá de provider por defecto. |
| Resultados irrelevantes | Consulta muy amplia | Usá términos más específicos. |
| Marcadores `[citation:N]` sin fuente | Se borraron las citas guardadas | Volvé a investigar y regenerá. |
| Error de SSRF | URL SearxNG/Firecrawl no permitida | Revisá la lista de proxies de confianza y URLs permitidas. |
