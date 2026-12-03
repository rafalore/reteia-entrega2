---
title: Asistentes De Configuración (Wizards)
description: Los wizards son guías paso a paso para configurar cada área del panel Reteia. Están diseñados para usuarios que no son técnicos: explican cada opción, muestran…
audience: user
tags: [guides, wizards, asistentes, configuracion]
last_verified: 2026-09-21
status: draft
---
# Asistentes de configuración (wizards)

Los **wizards** son guías paso a paso para configurar cada área del panel Reteia. Están diseñados para usuarios que no son técnicos: explican cada opción, muestran los links oficiales y evitan que se omitan pasos importantes.

> [!TIP]
> Cada wizard explica las opciones en lenguaje simple: no necesitás conocimientos técnicos para completarlos con éxito.

## Acceso

Desde el panel, andá a **Configurar → Asistentes** o visitá directamente `/admin/wizards`.

También podés iniciar un asistente específico desde la página de configuración correspondiente; cada una tiene un botón **"Iniciar configuración guiada"**.

## Wizards disponibles

| Ruta | Área | Pasos principales |
|------|------|-------------------|
| `/admin/wizard/general` | Configuración general | Empresa, URL, zona horaria, notificaciones, usuarios iniciales |
| `/admin/wizard/brand` | Marca | Logo, favicon, colores, slogan, datos de contacto, preview |
| `/admin/wizard/prompts` | Prompts maestros | system_master, community_master, image_master, image_edit_master, video_master, audio_master |
| `/admin/wizard/llm` | Modelos de lenguaje | Proveedor, API key, endpoint, modelo, temperatura, fallback |
| `/admin/wizard/email` | Email | Proveedor, SMTP/credenciales, test de envío |
| `/admin/wizard/ads` | Publicidad | Red publicitaria, cuenta, primera campaña, conceptos |
| `/admin/wizard/plagiarism` | Originalidad | Proveedor local/web/Copyleaks, URLs, API keys |
| `/admin/wizard/research` | Investigación y citas | Proveedor por defecto, SearxNG, Tavily, SerpAPI, Firecrawl |
| `/admin/wizard/seo` | Asistente SEO | Google Search Console, DataForSEO, Google Trends |
| `/admin/wizard/email-channel` | Canal de email | Brevo, Resend, Mailchimp o SMTP, remitente, test |
| `/admin/wizard/wordpress` | WordPress | Sitio, Application Password, categoría/tags default |
| `/admin/wizard/grammar` | Corrector gramatical | LanguageTool, fallbacks, idioma, revisión automática |
| `/admin/wizard/templates` | Plantillas de contenido | Uso de la biblioteca y carga de plantillas por defecto |
| `/admin/wizard/mcp` | MCP / SgChat | Habilitar servidor, API key, tools permitidas, test |
| `/admin/wizard/linkedin` | LinkedIn | App developer, credenciales, scopes, test |
| `/admin/wizard/twitter` | X / Twitter | App developer, credenciales, redirect URI, test |
| `/admin/wizard/facebook` | Facebook | Meta app, page token, test |
| `/admin/wizard/instagram` | Instagram | App review, business account, test |
| `/admin/wizard/bluesky` | Bluesky | Handle + app password, test |
| `/admin/wizard/tiktok` | TikTok | Developer app, scopes, test |
| `/admin/wizard/pinterest` | Pinterest | App, board, test |
| `/admin/wizard/youtube` | YouTube | Google Cloud Console, API v3, test |
| `/admin/wizard/threads` | Threads | Meta app, scopes, test |
| `/admin/wizard/mastodon` | Mastodon | Instancia, OAuth dinámico, test |
| `/admin/wizard/reddit` | Reddit | App/script, credenciales, test |
| `/admin/wizard/twitch` | Twitch | Developer app, OAuth, test |
| `/admin/wizard/telegram` | Telegram | BotFather, token, test |
| `/admin/wizard/search-verification` | Verificación Google/Bing | Search Console, Webmaster Tools, meta tags |
| `/admin/wizard/looker-studio` | Looker Studio | Conector, credenciales Google, test |
| `/admin/wizard/crm-connectors` | Conectores CRM | HubSpot, Salesforce, mapeo de campos |
| `/admin/wizard/automation` | Automatización | Webhooks entrantes/salientes, Zapier/Make/n8n |
| `/admin/wizard/tutorials` | Tutoriales | Generación y publicación de tutoriales en video |
| `/admin/wizard/modules` | Módulos y funciones | Tamaño de empresa, objetivo principal, preset recomendado (esencial/estándar/avanzado/total) |
| `/admin/wizard/ia-sota` | Funciones avanzadas de IA | Activación opt-in de los 8 módulos IA SOTA (búsqueda híbrida, grafo, evaluaciones, observabilidad, permisos por intención, planificación con alternativas, aprendizaje del revisor, ajuste fino de marca), cada uno con su guía y nota de dependencia del modo agentes autónomos donde aplica |
| `/admin/wizard/google-business` | Google Business | Cloud Console, location, test |

## Cómo funciona

1. Elegí el wizard desde el índice o desde la página de configuración.
2. Seguí los pasos numerados. La barra de progreso muestra dónde estás.
3. Completá los campos del formulario. Los obligatorios están marcados con `*`.
4. Usá **Siguiente** para avanzar, **Anterior** para corregir y **Saltar este paso** cuando aplique.
5. Al finalizar, presioná **Guardar y finalizar**.

El panel guarda tu progreso parcial en la tabla `wizard_progress`, así podés retomar más tarde.

## Tutoriales de credenciales embebidos

Los wizards de conexión de plataformas (Facebook, Instagram, X/Twitter, TikTok, Pinterest, LinkedIn, Google Business/Looker Studio/YouTube, Threads, HubSpot y Salesforce) incluyen una guía colapsable **"¿Cómo consigo estas credenciales?"** en el paso de credenciales: el paso a paso del portal de desarrolladores de cada plataforma, con variables de entorno exactas, callbacks a configurar, errores comunes y enlaces a la documentación.

El mismo patrón cubre los wizards que conectan servicios externos (CW-126): Bluesky, Mastodon, Telegram, Reddit, Twitch, WordPress, escritores IA (Writesonic, Copy.ai, Rytr, Simplified), proveedores LLM (BYOK y configuración del sistema), servidor MCP, alta de ODoo por MCP, webhooks de salida, OAuth de plataformas de ads, SMTP, LanguageTool, SEO/Search Console, investigación con citas, Copyleaks, verificación de buscadores y notificaciones de Slack. Cada tutorial nombra el campo exacto del wizard donde pegar cada credencial.

Desde CW-127 la cobertura es total y sin excepciones: los wizards internos sin credenciales (marca, plantillas de contenido, módulos, prompts maestros y el paso de conectores manuales de escritores IA) también llevan su panel colapsable, pero con título **"Cómo usar esta configuración"**: una guía de uso en español para no técnicos (qué hace cada sección, qué significa cada campo con ejemplos de valores, tips 💡 y advertencias ⚠️) en vez de instrucciones de portal de desarrolladores. Usan el mismo renderer con el `panelTitle` opcional de `CredentialTutorial` y `envVars: []`.

El contenido vive en dos módulos (`src/wizards/credential-tutorials.ts` para OAuth de plataformas, CW-125, y `src/wizards/service-tutorials.ts` para servicios, CW-126) y refleja la misma información que las guías detalladas de `docs/guides/`; si una plataforma cambia su portal, se actualiza ahí y en la guía correspondiente. Los tests de drift (`credential-tutorials.test.ts` y `service-tutorials.test.ts`) verifican que cada variable de entorno mencionada exista en `.env.example` y que cada wizard efectivamente renderice su panel.

### Capturas reales de la ventana (CW-128)

Desde CW-128 el panel de tutorial también muestra una **captura real de la ventana del panel** para ese paso: el HTML del wizard renderizado con el framework real y fotografiado con Chromium, junto con un manifiesto de hashes (`public/docs-shots/manifest.json`). Un test anti-drift (`tutorial-shots.test.ts`) falla si la interfaz cambia sin regenerar la captura, así la imagen nunca muestra algo distinto a lo que ve el operador. Cómo regenerarlas: [`TUTORIAL_SHOTS.md`](./TUTORIAL_SHOTS.md).

### First Run: plan de alta y Centro de activación (CW-129, CW-130)

El asistente de alta (`/admin/onboarding`) publica además su estado como **plan** en `GET /admin/onboarding/plan`: una forma aditiva y estable (`{essential[], activated[], cursor, essential_done, guided_done}`) pensada para que otro sistema — por ejemplo SgChat — pueda leer qué pasos esenciales faltan, qué extras están activados y dónde reanudar, sin scrapear HTML.

El **Centro de activación** (`/admin/activation`) es la página donde ves las secciones complementarias (redes, ads, email, CRM) con su estado real — apagadas por defecto — y un botón «Configurar» a cada asistente propio; no tiene interruptores (patrón `_NO_TOGGLE`). Detalle: [`ACTIVATION_HUB.md`](./ACTIVATION_HUB.md).

## Persistencia

- Los wizards de **configuración general**, **marca**, **MCP**, **plagiarism**, **research**, **SEO**, **gramática** y **plantillas** guardan directamente en `app_settings` (o en sus tablas correspondientes) al finalizar.
- Los wizards de **canal de email** y **WordPress** crean registros en sus tablas (`email_configs` y `wordpress_sites`).
- Los wizards de **LLM**, **email (notificaciones)**, **ads** y **redes sociales** son principalmente guías; algunas credenciales se siguen guardando desde sus respectivas páginas de configuración por seguridad.

## Links oficiales incluidos

Cada wizard incluye links a la documentación oficial de la plataforma, por ejemplo:

- [LinkedIn Developers](https://www.linkedin.com/developers/)
- [X Developer Portal](https://developer.x.com/en/portal/projects-and-apps)
- [Meta for Developers](https://developers.facebook.com/apps/)
- [Google Cloud Console](https://console.cloud.google.com/apis/credentials)
- [OpenAI API keys](https://platform.openai.com/api-keys)
- [OpenRouter](https://openrouter.ai/keys)
- [Groq](https://console.groq.com/keys)
- [Cerebras Cloud](https://cloud.cerebras.ai/)
- [DeepSeek](https://platform.deepseek.com/api_keys)
- [Qwen / Dashscope](https://dashscope.aliyun.com/)
- [SendGrid](https://docs.sendgrid.com/)
- [Mailgun](https://documentation.mailgun.com/)
- [Brevo](https://developers.brevo.com/)
- [Postmark](https://postmarkapp.com/developer)
- [Resend](https://resend.com/docs)
- [MCP](https://modelcontextprotocol.io/introduction)

## Desarrollo

Los wizards están en `src/wizards/` y usan el framework de `src/wizard-framework.ts`.

Para agregar un nuevo wizard:

1. Creá un archivo en `src/wizards/<id>.ts` que exporte un objeto `Wizard`.
2. Registralo en `src/wizards/index.ts`.
3. La ruta `/admin/wizard/<id>` se genera automáticamente.

### Estructura de un paso

```typescript
{
  id: 'company',
  title: 'Nombre de la empresa',
  intro: 'Este nombre se usa en emails y prompts.',
  fields: [
    { name: 'company_name', label: 'Empresa', required: true },
  ],
}
```

Para contenido personalizado usá `render`:

```typescript
{
  id: 'preview',
  title: 'Vista previa',
  skippable: true,
  render: (ctx) => `<p>URL del panel: ${ctx.panelUrl}</p>`,
}
```

## Tests

Los tests de wizards están en `src/wizards.test.ts` y cubren:

- Renderizado del framework.
- Registro de todos los wizards.
- Progreso persistente en base de datos.
- Cobertura de pasos clave.

Para ejecutarlos:

```bash
bun test src/wizards.test.ts
```
