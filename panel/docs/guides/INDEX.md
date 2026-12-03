---
title: Índice De Guías
description: Documentación técnica de Reteia.
audience: user
tags: [guides, index, indice, guias]
last_verified: 2026-11-12
status: draft
---
> [!INFO]
> Documentación oficial del **Panel IA**. Todas las guías son paso a paso, con links oficiales y sin tecnicismos innecesarios.

# 📚 Índice de Guías

## 🚀 Primeros pasos
1. [📘 Manual de usuario completo](/admin/docs/guides/MANUAL_USUARIO.md) — guía general del sistema con capturas oficiales de cada pantalla.
2. [🛠️ Instalación](/admin/docs/guides/INSTALLATION.md) — instalar el panel en un servidor Linux.
3. [🔒 HTTPS con Let's Encrypt](/admin/docs/guides/SSL_SETUP.md) — exponer el panel con dominio propio y certificado gratuito.
4. [🌟 Primeros pasos](/admin/docs/guides/GETTING_STARTED.md) — login y panorama general.
5. [🔐 Login y 2FA](/admin/docs/guides/LOGIN_AND_2FA.md) — acceso seguro.
6. [👥 Usuarios y Roles](/admin/docs/guides/USERS_AND_ROLES.md) — gestionar equipo y permisos.
7. [🎨 Configuración de Marca](/admin/docs/guides/BRAND_SETUP.md) — configurar identidad de la empresa.
8. [📲 Instalación como app (PWA)](/admin/docs/guides/PWA.md) — agregar el panel a escritorio o móvil con manifest dinámico.

## 🤖 Proveedores de IA
9. [🧠 Configurar LLM](/admin/docs/guides/LLM_SETUP.md) — Ollama, OpenRouter, OpenAI, Groq.
10. [🖼️ Configurar IA de Imágenes](/admin/docs/guides/IMAGE_AI_SETUP.md) — Pollinations, OpenAI, Stability, Flux.
11. [🎬 Configurar IA de Video](/admin/docs/guides/VIDEO_AI_SETUP.md) — Replicate, Fal, Runway.
12. [🔊 Configurar IA de Audio](/admin/docs/guides/AUDIO_AI_SETUP.md) — ElevenLabs, Suno, Udio.
13. [🛡️ LÃ­mites de seguridad](/admin/docs/guides/GUARDRAILS.md) — filtros y controles sobre prompts.
14. [🧠 Master Prompt Pilar](/admin/docs/guides/MASTER_PROMPT.md) — la constitución de la IA del panel.

## 🔍 Investigación y originalidad
15. [✓ Verificación de Originalidad](/admin/docs/guides/PLAGIARISM.md) — plagiarism checker con DuckDuckGo, SearxNG y Copyleaks.
16. [🔎 Investigación y Citas](/admin/docs/guides/RESEARCH_CITATIONS.md) — fuentes web y citas APA/MLA con SearxNG, Tavily, SerpAPI y Firecrawl.
17. [🔌 Content Providers](/admin/docs/guides/CONTENT_PROVIDERS.md) — investigación, citas y originalidad: claves de SearxNG, Tavily, SerpAPI, Firecrawl y Copyleaks.

## 🧠 Contenido inteligente
18. [🔎 Asistente SEO](/admin/docs/guides/SEO_ASSISTANT.md) — optimizar títulos, meta descriptions, headings y keywords.
19. [📈 Predicción de engagement](/admin/docs/guides/ENGAGEMENT_PREDICTOR.md) — estimar rendimiento de borradores y variantes A/B.
20. [🗣️ Voz de marca](/admin/docs/guides/BRAND_VOICE.md) — perfiles de tono inyectados en los prompts maestros.
21. [🏷️ Hashtag Suggestions AI](/admin/docs/guides/HASHTAGS.md) — sugerencia inteligente de hashtags por red.
- [🎬 Carruseles y reels (Estudio de contenido)](/admin/docs/guides/CONTENT_STUDIO.md) — suite de 13 playbooks de contenido para redes (hooks, reels, captions, calendario, viralidad) con cualquier LLM y aprobación humana obligatoria.
- [📚 RAG (conocimiento para la IA)](/admin/docs/guides/RAG.md) — base de conocimientos para respuestas fundamentadas: búsqueda híbrida (BM25 + vectorial, opt-in) y Grafo de conocimiento (GraphRAG, opt-in).
- [🧪 Evaluaciones de IA](/admin/docs/guides/EVALUACIONES.md) — medí la calidad de los textos que genera la IA con casos de prueba (golden set) y un juez automático (pass^k).

## 🔬 Módulos avanzados de IA (opt-in, vienen apagados)

- [📈 Observabilidad (trazas y costo de IA)](/admin/docs/guides/OBSERVABILIDAD.md) — trazas de llamadas al modelo, herramientas y corridas de agentes, con costo estimado por cliente y latencia p50/p95.
- [🛡️ Permisos de herramientas por intención](/admin/docs/guides/PERMISOS_INTENCION.md) — cada corrida del runtime agentico solo ejecuta las herramientas de su intención; los intentos fuera de lista quedan registrados.
- 🧩 Ajuste fino de marca (adapters LoRA) — [guía](guides/LORA_ADAPTERS.md): dataset de entrenamiento desde tus aprobaciones y rechazos, script para entrenar en GPU propia (Google Colab) y registro del adapter para Ollama.
- [🧠 Aprendizaje del revisor (reflexión)](/admin/docs/guides/REFLEXION.md) — el revisor de los goals autónomos recuerda correcciones pasadas (hasta 5 lecciones por cliente) y las tiene en cuenta en las próximas revisiones.
- [🌳 Planificación con alternativas (árbol de planes)](/admin/docs/guides/TOT_PLANNER.md) — el planificador de goals compara varias alternativas con una regla fija de costo y riesgo, descarta las débiles y se queda con la mejor (requiere modo agentes autónomos).

## 🌐 Redes sociales
22. [💼 LinkedIn](/admin/docs/guides/LINKEDIN_SETUP.md)
23. [🐦 X / Twitter](/admin/docs/guides/TWITTER_SETUP.md)
24. [📘 Facebook Pages](/admin/docs/guides/FACEBOOK_SETUP.md)
25. [📷 Instagram Business](/admin/docs/guides/INSTAGRAM_SETUP.md)
26. [🦋 Bluesky](/admin/docs/guides/BLUESKY_SETUP.md)
27. [🎵 TikTok](/admin/docs/guides/TIKTOK_SETUP.md)
28. [📌 Pinterest](/admin/docs/guides/PINTEREST_SETUP.md)
29. [🗺️ Google Business Profile](/admin/docs/guides/GOOGLE_BUSINESS_SETUP.md)
30. [🎬 YouTube](/admin/docs/guides/YOUTUBE_SETUP.md)
31. [🧵 Threads](/admin/docs/guides/THREADS_SETUP.md)
32. [🐘 Mastodon](/admin/docs/guides/MASTODON_SETUP.md)
33. [💬 WhatsApp Business](/admin/docs/guides/WHATSAPP_SETUP_RETIRED.md) — **legacy / retirado; pertenece al scope de SgChat**
34. [⭐ Review Management Dashboard](/admin/docs/guides/REVIEW_MANAGEMENT.md) — gestión unificada de reseñas.
35. [📥 Mensajes (Unified Inbox)](/admin/docs/guides/UNIFIED_INBOX.md) — comentarios, menciones, DMs y reseñas en un solo lugar.
36. [📡 RSS Auto-Posting](/admin/docs/guides/RSS_AUTO_POSTING.md) — curación automática de feeds RSS.

## ✍️ Flujos de trabajo de contenido
37. [📝 Generar Contenido](/admin/docs/guides/GENERATE_CONTENT.md) — posts, artículos y packs.
38. [📋 Plantillas de Contenido](/admin/docs/guides/CONTENT_TEMPLATES.md) — biblioteca de plantillas por red, industria y objetivo.
39. [🖼️ Generar Imágenes](/admin/docs/guides/GENERATE_IMAGE.md) — con branding y editor gráfico.
40. [🎨 Usar el Editor de Imágenes](/admin/docs/guides/IMAGE_EDITOR.md) — capas de texto, imagen y formas.
41. [🎬 Generar Videos](/admin/docs/guides/GENERATE_VIDEO.md) — desde imágenes, con sonido.
42. [🎞️ Post-producción de Video](/admin/docs/guides/VIDEO_POST_PRODUCTION.md) — texto animado, branding y audio mix.
43. [🔊 Generar Audio](/admin/docs/guides/AUDIO_GENERATION.md) — música, FX y voice-over.
44. [📤 Subir Media](/admin/docs/guides/MEDIA_UPLOAD.md) — imágenes, videos y audio propios.
45. [✍️ Editor de Texto Enriquecido](/admin/docs/guides/EDITOR.md) — WYSIWYG para borradores y posts.
46. [🧪 A/B Testing](/admin/docs/guides/AB_TESTING.md) — comparar variantes y elegir ganador.
47. [♻️ Reutilizar contenido con IA](/admin/docs/guides/REPURPOSING.md) — generar variantes de un borrador para varias redes.
48. [♻️ Content Recycling](/admin/docs/guides/CONTENT_RECYCLING.md) — republicar contenido evergreen con variaciones de IA.
49. [📤 Publicar Contenido](/admin/docs/guides/PUBLISH_CONTENT.md) — programar o publicar ahora.
50. [📦 Bulk Schedule](/admin/docs/guides/BULK_SCHEDULE.md) — programar publicaciones masivas desde CSV/Excel (hasta 500 filas).
51. [🔗 UTM Builder + ROI Tracking](/admin/docs/guides/UTM_ROI.md) — URLs con seguimiento y métricas de campaña.
52. [📊 Analytics y KPIs](/admin/docs/guides/ANALYTICS.md) — leer métricas y reportes.
53. [🕒 Best Time to Post](/admin/docs/guides/BEST_TIME_TO_POST.md) — heatmap de horarios óptimos por red con datos reales.
54. [🚀 Deploy del Sitio Web](/admin/docs/guides/DEPLOY.md) — build y deploy a GoDaddy.
55. [🤝 Employee Advocacy](/admin/docs/guides/EMPLOYEE_ADVOCACY.md) — campañas para que empleados compartan contenido corporativo.
56. [🔗 Link in Bio](/admin/docs/guides/LINK_IN_BIO.md) — microsites desplegables para perfiles sociales.

## 📧 Canales y CMS
57. [📧 Canal de Email](/admin/docs/guides/EMAIL_CHANNEL.md) — configurar Brevo, Resend, Mailchimp y SMTP; crear campañas con A/B, test y programación.
57a. [✉️ Reteia Mailing](/admin/docs/guides/ENVIALOSIMPLE.md) — email marketing de tu marca: listas, contactos, campañas (crear, programar, enviar, estado) y webhooks entrantes.
58. [🎨 Mailing Studio](/admin/docs/guides/ENVIALOSIMPLE.md#8-mailing-studio-cw-190-campañas-con-ia-plantillas-y-ab) — campañas de email con IA, plantillas, test de envío obligatorio, A/B y seguimiento (requiere Reteia Mailing).
59. [🎯 Centro omnicanal](/admin/docs/guides/OMNICHANNEL.md) — un brief → todos los canales (LinkedIn, X, Facebook, Instagram, TikTok, blog y email), con aprobación humana y programación centralizada.
58. [📝 Conector WordPress](/admin/docs/guides/WORDPRESS_CONNECTOR.md) — publicar posts desde el panel con Application Passwords.
67. [📨 Autenticación de email (SPF, DKIM y DMARC)](/admin/docs/guides/DNS_EMAIL_AUTHENTICATION.md) — los tres registros DNS para que tus campañas no caigan en spam; paso a paso en GoDaddy con ejemplos exactos.

## 🔐 Seguridad
59. [🔐 Seguridad y Buenas Prácticas](/admin/docs/guides/SECURITY.md)
60. [🔍 Escáner de seguridad de dependencias](/admin/docs/guides/SECURITY_SCAN.md)
61. [⚠️ Detección de Colisiones en Equipo](/admin/docs/guides/COLLISION.md) — referencia técnica de la tabla y endpoints.
62. [🔒 Bloqueos de edición en equipo (UI)](/admin/docs/guides/COLLISION_LOCKS.md) — adquirir, liberar y resolver conflictos desde la interfaz.

## 🏢 Licencias y updates
63. [🔑 Gestión de Licencias](/admin/docs/guides/LICENSE_MANAGEMENT.md) — **obsoleto**: el sistema de licencias fue eliminado; todas las funciones están siempre habilitadas.
64. [⚙️ Configuración del Servidor](/admin/docs/guides/SERVER_SETTINGS.md) — release server y updates sin editar `.env`.
65. [📰 Narrative Reports](/admin/docs/guides/NARRATIVE_REPORTS.md) — informe semanal automático de publicaciones exitosas por red.
66. [🔄 Actualizaciones del Sistema](/admin/docs/guides/UPDATES.md) — updates con firma y rollback.

## 🎯 Marketing y competencia
68. [🏆 Casos de éxito y testimonios](/admin/docs/guides/CASE_STUDIES.md) — ABM de casos y renderizado en la landing de Reteia.
69. [🏁 Benchmarking de competidores](/admin/docs/guides/COMPETITOR_BENCHMARK.md) — trackear competidores y comparar métricas.
70. [🤝 Influencer CRM](/admin/docs/guides/INFLUENCER_CRM.md) — gestión de influencers y colaboraciones.
71. [🧰 SocialCore Kit](/admin/docs/guides/SOCIALCORE_KIT.md) — generar copies, imágenes, hashtags y CTAs de campaña por red.

## 📢 Publicidad pagada
72. [💰 Publicidad pagada (Ads)](/admin/docs/guides/ads.md) — Meta, LinkedIn, X, TikTok y Pinterest.
73. [💬 Sincronización de comentarios de Ads](/admin/docs/guides/AD_COMMENTS_SYNC.md) — comentarios de Meta y LinkedIn Ads en el inbox.

## 🔌 Integraciones
74. [🔌 Conectar SgChat por MCP](/admin/docs/guides/mcp-sgchat.md) — servidor MCP, API key y herramientas permitidas; incluye el transporte Streamable HTTP para clientes MCP estándar (§12) y la nota de roadmap de OAuth 2.1 (§13).
75. [🔔 Notificaciones y alertas de Slack](/admin/docs/guides/SLACK_NOTIFICATIONS.md) — webhook de Slack para alertas opcionales.
76. [🧩 Extensión de navegador Reteia](/admin/docs/guides/BROWSER_EXTENSION.md) — clip + quick post desde el navegador.
77. [📊 Looker Studio](/admin/docs/guides/LOOKER_STUDIO.md) — dashboards personalizados con Google.
78. [🤝 HubSpot Connector](/admin/docs/guides/HUBSPOT_CONNECTOR.md) — sync de contactos y leads.
79. [☁️ Salesforce Connector](/admin/docs/guides/SALESFORCE_CONNECTOR.md) — sync de oportunidades y cuentas.
80. [💬 Slack Connector](/admin/docs/guides/SLACK_CONNECTOR.md) — alertas y comandos desde canales.
81. [⚡ Automatización con Zapier, Make y n8n](/admin/docs/guides/AUTOMATION_WEBHOOKS.md) — webhooks entrantes y salientes.
82. [🎬 ffmpeg y Medios](/admin/docs/guides/FFMPEG_HELPER.md) — verificar dependencias de video.
83. [🔍 Verificación Google/Bing](/admin/docs/guides/SEARCH_VERIFICATION.md) — Search Console y Webmaster Tools.

## 🪄 Wizards de configuración
84. [🪄 Wizards](/admin/docs/guides/wizards.md) — configuraciones paso a paso para proveedores de contenido, SEO, email, WordPress, gramática, plantillas, redes sociales y módulos.

## 🧩 Módulos, conocimiento y sitio del cliente
85. [🧩 Módulos y funciones on/off](/admin/docs/guides/MODULOS.md) — activá o desactivá funciones con presets (esencial/estándar/avanzado/total) o a tu medida.
86. [🔌 Conectores de conocimiento](/admin/docs/guides/conectores-conocimiento.md) — sumá fuentes de conocimiento: sitio web, PDF, DOCX, texto, base de datos, Google Drive y MCP.
87. [💬 Widget de chat embebible](/admin/docs/guides/embed-widget.md) — pegá un chat con IA en cualquier landing de tu cliente.

## ✍️ Corrector gramatical
88. [✍️ Corrector gramatical](/admin/docs/guides/GRAMMAR.md) — LanguageTool, fallbacks y uso en el editor WYSIWYG.

## 📖 Referencia
89. [📡 Referencia de API](/admin/docs/guides/API_REFERENCE.md) — endpoints REST, webhooks y herramientas MCP.

## 🆘 Ayuda
90. [🛠️ Solución de Problemas](/admin/docs/guides/TROUBLESHOOTING.md)
91. [🗺️ Tour interactivo del panel](/admin/docs/guides/PRODUCT_TOUR.md) — onboarding paso a paso con overlay.
92. [🤖 Bot de ayuda de la documentación](/admin/docs/guides/DOCS_CHATBOT.md) — el asistente "¿Necesitás ayuda?" de las páginas de docs: cómo preguntar, qué hace cuando no sabe, reindexar, feedback y límites.

## 🧪 Testing y calidad
93. [🧪 Reportes de tests y cobertura](/admin/docs/guides/REPORTES_TESTS.md) — ejecutar tests, ver cobertura y descargar reportes HTML/LCOV.

## 🤖 Runtime agentico
94. [🤖 Modo agentes autónomos](/admin/docs/guides/AGENTIC_RUNTIME.md) — tareas de IA de varios pasos que se ejecutan solas, con tope de presupuesto, pausa y aviso, aprobación por paso, corrección a mano y revisor de calidad (default OFF).
95. [🏢 Gestión de tenants por agentes](/admin/docs/guides/TENANT_AGENTS.md) — altas, suspensiones y reactivaciones de empresas propuestas por agentes, siempre con aprobación humana y sin tocar la instalación propia.

## 🌐 Redes sociales adicionales
- [🤖 Configurar Reddit](/admin/docs/guides/REDDIT.md)
- [✈️ Configurar Telegram](/admin/docs/guides/TELEGRAM.md)
- [🎮 Configurar Twitch](/admin/docs/guides/TWITCH.md)
- [🛍️ Configurar TikTok Shop](/admin/docs/guides/TIKTOK_SHOP.md)

## ⚙️ Setup, operación y cumplimiento
- [🚀 Centro de activación (Activation Hub)](/admin/docs/guides/ACTIVATION_HUB.md)
- [🧭 Wizard de alta de cliente (First Run)](/admin/docs/guides/ONBOARDING_WIZARD.md)
- [🛡️ GDPR / LGPD](/admin/docs/guides/GDPR_LGPD.md)
- [♿ Guía de Accesibilidad WCAG 2.2 AA](/admin/docs/guides/AUDITORIA_WCAG.md)
- [🤝 Co-Edición en Tiempo Real de Borradores](/admin/docs/guides/COEDITING.md)

## 📱 Plataforma, tutoriales y ayuda visual
- [📲 Compilar y ejecutar la app nativa (Capacitor)](/admin/docs/guides/CAPACITOR.md)
- [🎬 Tutoriales en video](/admin/docs/guides/VIDEO_TUTORIALS.md)
- [📸 Capturas reales de los tutoriales embebidos](/admin/docs/guides/TUTORIAL_SHOTS.md)

## 🌍 English guides
- [Index of Guides](/admin/docs/guides/INDEX.en.md)
- [Getting Started](/admin/docs/guides/GETTING_STARTED.en.md)
- [Login & 2FA](/admin/docs/guides/LOGIN_AND_2FA.en.md)
- [Settings Panel](/admin/docs/guides/SETTINGS_PANEL.en.md)
- [Social Accounts](/admin/docs/guides/SOCIAL_ACCOUNTS.en.md)
- [Configure LinkedIn](/admin/docs/guides/LINKEDIN_SETUP.en.md)
- [Generate Content](/admin/docs/guides/GENERATE_CONTENT.en.md)
- [Editorial Calendar](/admin/docs/guides/EDITORIAL_CALENDAR.en.md)
- [Publish Content on Networks and Blog](/admin/docs/guides/PUBLISH_CONTENT.en.md)
- [Troubleshooting Hub](/admin/docs/guides/TROUBLESHOOTING.en.md)

---

> [!TIP]
> Hacé clic en cualquier enlace para ir a la guía. También podés acceder desde el panel en `/admin/help` o `/admin/docs`.

> [!INFO]
> Para el mapa completo de rutas del panel y su guía asociada, ver [`ROUTE_MAP.md`](/admin/docs/guides/ROUTE_MAP.md). Las rutas que aún no tienen guía dedicada están listadas en [`MISSING_GUIDES.md`](/admin/docs/guides/MISSING_GUIDES.md).
