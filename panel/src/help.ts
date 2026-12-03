/**
 * help.ts - Static help content catalog and lookup helpers.
 *
 * This file holds the topic definitions, onboarding checklists, and route-to-topic
 * mapping that power the contextual help panel. All UI text is kept in Spanish to
 * match the product language; only documentation comments are in English.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

/**
 * HelpTopic - A single help article shown in the contextual help panel.
 */
export interface HelpTopic {
  id: string;
  title: string;
  category: string;
  content: string;
  steps?: string[];
  related?: string[];
  /**
   * CW-199: optional official-documentation links rendered as a clickable
   * list by helpTopicPage (topic.content and topic.steps are escaped plain
   * text, so links need their own structured field).
   */
  links?: HelpTopicLink[];
}

/**
 * HelpTopicLink - One official documentation link shown inside a help topic.
 */
export interface HelpTopicLink {
  label: string;
  url: string;
  /** Short "what is it for" line shown next to the link. */
  hint?: string;
}

/**
 * HelpChecklist - A named checklist used for onboarding or guided setup.
 */
export interface HelpChecklist {
  key: string;
  title: string;
  items: { key: string; label: string; actionUrl?: string }[];
}

/**
 * OFFICIAL_DOC_LINKS - CW-199: single source of truth for the official
 * vendor documentation URL of every integration the panel can configure.
 *
 * The consolidated 'enlaces-oficiales' help topic renders from this list and
 * the settings screens point users to that topic, so an operator always
 * reaches the real vendor portal (never a third-party tutorial) to create
 * each API key / OAuth credential. Every URL here was verified to respond
 * (possibly via the vendor's login redirect) on the vendor's official domain.
 */
export interface OfficialDocLink {
  /** Integration name shown in the help topic. */
  integration: string;
  /** One-line, non-technical purpose (what you use it for in the panel). */
  purpose: string;
  /** Official vendor page where the credential is created or managed. */
  url: string;
}

export const OFFICIAL_DOC_LINKS: OfficialDocLink[] = [
  // LLM providers (/admin/settings/llm)
  { integration: 'Ollama', purpose: 'IA local, sin costo por llamada y sin que los datos salgan del servidor', url: 'https://ollama.com/download' },
  { integration: 'OpenAI', purpose: 'Modelos GPT para generar textos e imágenes', url: 'https://platform.openai.com/api-keys' },
  { integration: 'OpenRouter', purpose: 'Una sola API key para cientos de modelos de distintos fabricantes', url: 'https://openrouter.ai/keys' },
  { integration: 'Anthropic', purpose: 'Modelos Claude para generar y mejorar textos', url: 'https://console.anthropic.com/settings/keys' },
  { integration: 'Google Gemini', purpose: 'Modelos Gemini de Google para textos', url: 'https://aistudio.google.com/api-keys' },
  { integration: 'Groq', purpose: 'Modelos de lenguaje de respuesta ultrarrápida', url: 'https://console.groq.com/keys' },
  { integration: 'DeepSeek', purpose: 'Modelos DeepSeek a bajo costo', url: 'https://platform.deepseek.com/api_keys' },
  { integration: 'Cerebras', purpose: 'Modelos de lenguaje de muy alta velocidad', url: 'https://cloud.cerebras.ai/' },
  { integration: 'Mistral', purpose: 'Modelos Mistral (endpoint compatible con OpenAI)', url: 'https://console.mistral.ai/' },
  { integration: 'Qwen (Alibaba)', purpose: 'Modelos Qwen vía la consola de Alibaba Cloud', url: 'https://dashscope.aliyun.com/' },
  // Social channels (/admin/community y wizards de cada red)
  { integration: 'Meta (Facebook e Instagram)', purpose: 'Publicar y leer métricas de Facebook, Instagram y Threads', url: 'https://developers.facebook.com/apps/' },
  { integration: 'LinkedIn', purpose: 'Publicar como perfil o página y leer métricas de la empresa', url: 'https://www.linkedin.com/developers/apps' },
  { integration: 'X / Twitter', purpose: 'Publicar tuits y leer métricas de la cuenta', url: 'https://developer.x.com/en/portal/projects-and-apps' },
  { integration: 'TikTok', purpose: 'Publicar videos y leer métricas de la cuenta', url: 'https://developers.tiktok.com/' },
  { integration: 'Pinterest', purpose: 'Publicar pines y leer métricas de la cuenta', url: 'https://developers.pinterest.com/apps/' },
  { integration: 'Bluesky', purpose: 'Publicar en Bluesky con contraseña de aplicación', url: 'https://bsky.app/settings/app-passwords' },
  { integration: 'YouTube', purpose: 'Subir videos y leer métricas del canal (habilitá la YouTube Data API v3 en Google Cloud)', url: 'https://console.cloud.google.com/apis/library/youtube.googleapis.com' },
  { integration: 'Google Business', purpose: 'Publicar novedades y leer métricas de la ficha de negocio (credencial de Google Cloud)', url: 'https://console.cloud.google.com/' },
  // Email (/admin/settings/envialosimple y /admin/email-configs)
  { integration: 'Reteia Mailing', purpose: 'Campañas de email marketing masivas (clave API v4 de tu cuenta)', url: 'https://app.envialosimple.com' },
  { integration: 'Brevo', purpose: 'Email transaccional o campañas vía API (clave SMTP/API)', url: 'https://app.brevo.com/settings/keys/api' },
  { integration: 'Resend', purpose: 'Email transaccional para desarrolladores', url: 'https://resend.com/api-keys' },
  { integration: 'Mailchimp', purpose: 'Email marketing y automatizaciones (API key de la cuenta)', url: 'https://mailchimp.com/help/about-api-keys/' },
  { integration: 'Gmail (SMTP)', purpose: 'Contraseña de aplicación de 16 letras para enviar por SMTP', url: 'https://myaccount.google.com/apppasswords' },
  // Advertising (/admin/ad-accounts y wizard de Ads)
  { integration: 'Meta Ads', purpose: 'Campañas publicitarias de Facebook e Instagram (token de acceso)', url: 'https://business.facebook.com/settings/' },
  { integration: 'LinkedIn Ads', purpose: 'Campañas publicitarias de LinkedIn (cuenta y organización)', url: 'https://www.linkedin.com/campaignmanager/' },
  { integration: 'X Ads', purpose: 'Campañas publicitarias de X', url: 'https://ads.x.com/' },
  { integration: 'TikTok Ads', purpose: 'Campañas publicitarias de TikTok', url: 'https://ads.tiktok.com/' },
  { integration: 'Pinterest Ads', purpose: 'Campañas publicitarias de Pinterest', url: 'https://ads.pinterest.com/' },
  // Other integrations
  { integration: 'WordPress', purpose: 'Publicar artículos del blog en sitios WordPress (REST API)', url: 'https://developer.wordpress.org/rest-api/' },
  { integration: 'MCP / SgChat', purpose: 'Servidor MCP de herramientas para agentes externos', url: 'https://modelcontextprotocol.io/' },
  { integration: 'Slack', purpose: 'Notificaciones del panel en un canal (webhook entrante)', url: 'https://api.slack.com/messaging/webhooks' },
  { integration: 'Webhooks (ejemplo Zapier)', purpose: 'Avisar a sistemas externos (Zapier, n8n, Make) cuando pasa algo en el panel', url: 'https://hooks.zapier.com/' },
  { integration: 'HubSpot', purpose: 'Sincronizar contactos con el CRM (app OAuth pública)', url: 'https://developers.hubspot.com/' },
  { integration: 'Salesforce', purpose: 'Sincronizar contactos con el CRM (Connected App)', url: 'https://developer.salesforce.com/' },
];

/**
 * HELP_TOPICS - Central catalog of help articles available in the panel.
 */
export const HELP_TOPICS: HelpTopic[] = [
  {
    id: 'getting-started',
    title: 'Primeros pasos',
    category: 'Básico',
    content: 'El panel de IA permite generar contenido, publicar en múltiples redes, analizar métricas y gestionar la marca desde un único lugar.',
    steps: [
      'Configurá la marca en /admin/brand.',
      'Conectá al menos un proveedor LLM en /admin/settings/llm.',
      'Configurá cuentas sociales en /admin/community.',
      'Generá tu primer borrador en /admin/generate.',
      'Revisá y aprobá el contenido en /admin/review.',
    ],
    related: ['configuracion-inicial', 'brand', 'settings', 'generate'],
  },
  {
    id: 'brand',
    title: 'Configuración de marca',
    category: 'Configuración',
    content: 'La marca define los colores, logo, slogan y datos que usa la IA para generar contenido consistente. También podés elegir entre modo claro, oscuro o sistema.',
    steps: [
      'Ingresá a /admin/brand.',
      'Completá nombre, slogan, descripción corta y datos de contacto.',
      'Subí el logo claro, logo oscuro y favicon.',
      'Verificá la vista previa en vivo.',
      'Cambiá el tema desde el botón Tema en el menú lateral.',
      'Guardá los cambios.',
    ],
    related: ['settings', 'prompts'],
  },
  {
    id: 'settings',
    title: 'Panel de control (configuración)',
    category: 'Configuración',
    content: 'El Panel de control (/admin/settings) es el centro de configuración: organiza todo en 14 categorías (Inteligencia artificial, Marca y voz, Email, Multimedia, Publicación, Sitios y publicación web, Usuarios y roles, Asistentes de configuración, Backups, Módulos, Seguridad, Sistema, Analítica y Cumplimiento). Cada tarjeta muestra con una pastilla si esa área está Configurada, Pendiente o con error, y con una barra de progreso qué tan completa está. Abajo tenés los interruptores para activar o pausar cada integración (modelos de IA, email, imagen, video y audio) sin entrar a cada formulario.',
    steps: [
      'Ingresá a Configurar → Panel de control (/admin/settings).',
      'Usá el buscador «Buscar ajuste…» para encontrar una opción sin saber en qué categoría está.',
      'Tocá una tarjeta para entrar a esa categoría de configuración.',
      'Si querés ver todo, cambiá el modo de Simple a Avanzado (el modo Simple oculta las opciones avanzadas).',
      'En la sección «Integraciones», activá o pausá cada servicio con el interruptor; al cambiar uno te lleva a la pantalla para verificar el resultado.',
      'Tené en cuenta que activar o pausar modelos de IA solo lo puede hacer el propietario del panel.',
    ],
    related: ['llm-config', 'brand', 'email-providers', 'multimedia', 'usuarios', 'sistema', 'cumplimiento'],
  },
  {
    id: 'llm-config',
    title: 'Configurar proveedores de IA',
    category: 'IA',
    content: 'Podés usar Ollama local y cualquier API compatible con OpenAI (OpenRouter, OpenAI, Groq, Cerebras, DeepSeek, Qwen, etc.).',
    steps: [
      'Andá a /admin/settings → IA → Proveedores LLM.',
      'Agregá un proveedor, nombre, endpoint, API key y modelo.',
      'Usá "Listar modelos" para ver opciones disponibles.',
      'Marcá uno como default y activá/desactivá según necesidad.',
      'Ordená prioridad con las flechas arriba/abajo.',
    ],
    related: ['settings', 'generate'],
  },
  {
    id: 'generate',
    title: 'Generar contenido',
    category: 'Contenido',
    content: 'La generación crea borradores de posts, artículos o packs completos adaptados a cada red social.',
    steps: [
      'Andá a /admin/generate.',
      'Elegí el tema, formato, tono, público objetivo y país.',
      'Seleccioná palabras clave y categoría.',
      'Hacé clic en Generar.',
      'Revisá el borrador en /admin/review.',
    ],
    related: ['review', 'publish'],
  },
  {
    id: 'review',
    title: 'Revisión y aprobación',
    category: 'Workflow',
    content: 'El flujo multinivel permite que editores revisen y administradores aprueben antes de publicar.',
    steps: [
      'Ingresá a /admin/review.',
      'Filtrá borradores por estado, tipo o país.',
      'Como editor, marcá "revisado por editor" (sigue pendiente).',
      'Como admin, aprobá o rechazá el borrador.',
      'Una vez aprobado, publicá o agendá.',
    ],
    related: ['generate', 'publish'],
  },
  {
    id: 'publish',
    title: 'Publicar contenido',
    category: 'Publicación',
    content: 'Desde /admin/deploy o el detalle de un borrador podés publicar en blog, LinkedIn, X, Facebook, Instagram, Bluesky, TikTok, Pinterest y Google Business.',
    steps: [
      'Seleccioná un borrador aprobado.',
      'Elegí los canales y cuentas destino.',
      'Decidí si incluir imagen.',
      'Publicá ahora o agendá fecha/hora.',
      'Revisá el histórico en /admin/publications.',
    ],
    related: ['review', 'accounts'],
  },
  {
    id: 'accounts',
    title: 'Cuentas sociales',
    category: 'Redes sociales',
    content: 'Conectá cuentas de LinkedIn, X, Facebook, Instagram, Bluesky, TikTok, Pinterest, Google Business, YouTube, Threads, Mastodon, Telegram, Reddit y Twitch. Cada una requiere su propia app de desarrollador o token.',
    steps: [
      'Andá a /admin/community.',
      'Seleccioná la red y seguí el flujo OAuth.',
      'Para LinkedIn, diferenciá entre personal, página y Community Management API.',
      'Verificá el estado con el botón Test.',
      'Renová tokens automáticamente cuando venzan.',
    ],
    related: ['publish', 'analytics'],
  },
  {
    id: 'analytics',
    title: 'Analytics y KPIs',
    category: 'Analytics',
    content: 'El dashboard de analytics centraliza métricas de todas las redes, con scorecards, metas, tendencias, comparativas y exportación CSV/PDF.',
    steps: [
      'Ingresá a /admin/analytics.',
      'Revisá los scorecards principales.',
      'Compará redes en el gráfico de barras.',
      'Analizá el heatmap por día/hora.',
      'Exportá datos en CSV.',
    ],
    related: ['accounts', 'publish'],
  },
  {
    id: 'looker-studio',
    title: 'Looker Studio',
    category: 'Analytics',
    content: 'Looker Studio permite vincular dashboards personalizados de Google con los reportes de analytics de Reteia. El módulo guarda la configuración OAuth y el ID del reporte; el intercambio real de tokens está bloqueado hasta configurar credenciales de Google Cloud.',
    steps: [
      'Creá un proyecto en Google Cloud Console.',
      'Habilitá la API de Looker Studio (Data Studio).',
      'Generá credenciales OAuth 2.0 y agregá la URI de redirección del panel.',
      'Ingresá a /admin/integrations/looker-studio y creá una conexión.',
      'Completá el Project ID, Client ID, Client Secret y el reporte a vincular.',
      'Usá el botón Test para verificar que la configuración se guardó correctamente.',
    ],
    related: ['analytics', 'wizards'],
  },
  {
    id: 'crm-connectors',
    title: 'Conectores CRM y Slack',
    category: 'Integraciones',
    content: 'Integrá Reteia con HubSpot, Salesforce y Slack para sincronizar contactos, leads y alertas. Los conectores están en modo esqueleto: guardan tokens y configuran webhooks; las llamadas reales a APIs requieren credenciales de app propias.',
    steps: [
      'Andá a /admin/integrations/hubspot, /admin/integrations/salesforce o /admin/integrations/slack.',
      'Creá una app en el portal del proveedor y obtené Client ID y Client Secret.',
      'Agregá la URI de redirección que muestra el formulario.',
      'Completá los datos y guardá la conexión.',
      'Usá el botón Test para verificar que la configuración se persistió.',
      'Cuando tengas credenciales reales, habilitá el sync desde el wizard.',
    ],
    related: ['automation-webhooks', 'settings'],
  },
  {
    id: 'automation-webhooks',
    title: 'Automatización con Zapier, Make y n8n',
    category: 'Integraciones',
    content: 'Configurá webhooks entrantes y salientes para conectar Reteia con Zapier, Make, n8n u otras plataformas de automatización. Los eventos de publicación y aprobación pueden disparar flujos externos; también podés recibir payloads firmados desde herramientas externas.',
    steps: [
      'Andá a /admin/integrations/automation.',
      'Elegí el proveedor (Zapier, Make, n8n o Custom).',
      'Copiá la URL de webhook entrante y pegala en la plataforma externa.',
      'Configurá el secret para verificar firmas de payloads entrantes.',
      'Activá los eventos salientes que querés enviar (post publicado, borrador aprobado).',
      'Usá el botón Test para enviar un payload de prueba.',
    ],
    related: ['crm-connectors', 'publish'],
  },
  {
    id: 'media-settings',
    title: 'Configuración de Medios y ffmpeg',
    category: 'Ajustes',
    content: 'Verificá que ffmpeg y ffprobe estén instalados en el servidor para generar y editar video. El panel muestra el estado, versión y codecs soportados, y avisa si falta alguna dependencia.',
    steps: [
      'Andá a /admin/settings/media.',
      'Revisá el estado de ffmpeg y ffprobe.',
      'Si falta, ejecutá el script scripts/check-ffmpeg.sh en el servidor.',
      'Verificá que aparezcan codecs como libx264, libx265 y aac.',
      'Reintentá la generación de video desde /admin/generate.',
    ],
    related: ['multimedia', 'generate'],
  },
  {
    id: 'search-verification',
    title: 'Verificación de dominio en Google y Bing',
    category: 'SEO',
    content: 'Verificá la propiedad de dominios en Google Search Console y Bing Webmaster Tools desde el panel. El token de verificación lo genera el buscador al agregar la propiedad: lo copiás de la consola, el asistente arma el registro DNS TXT o archivo HTML exacto para publicar y guarda el estado de cada verificación.',
    steps: [
      'Andá a /admin/wizard/search-verification.',
      'Elegí el proveedor (Google o Bing) y el dominio raíz.',
      'Elegí el método: DNS TXT (recomendado) o archivo HTML.',
      'Copiá el token de la consola del buscador (Search Console → Agregar propiedad, o Configuración → Verificación de la propiedad si ya existe) y pegalo en el paso «Token de verificación».',
      'Publicá el registro TXT en tu DNS o subí el archivo HTML a la raíz del sitio.',
      'Hacé clic en «Verificar» en la consola del buscador y, cuando confirme, marcá el dominio como verificado en /admin/search-verification.',
    ],
    related: ['seo-assistant', 'wizards'],
  },
  {
    id: 'assets',
    title: 'Biblioteca de assets',
    category: 'Assets',
    content: 'Subí imágenes, logos, fuentes, sonidos y videos para usarlos en generaciones y publicaciones.',
    steps: [
      'Andá a /admin/assets.',
      'Subí archivos y asigná tipo, carpeta y tags.',
      'Buscá por nombre o tag.',
      'Previsualizá antes de usar.',
      'Seleccioná assets desde generadores de imagen/video.',
    ],
    related: ['generate', 'brand'],
  },
  {
    id: 'prompts',
    title: 'Prompts maestros',
    category: 'IA',
    content: 'Los prompts maestros definen la voz de marca para community, imágenes, edición de imágenes, video y audio. Soportan variables como {brand.name} y {post.title}.',
    steps: [
      'Andá a /admin/prompts.',
      'Editá community_master, image_master, image_edit_master, video_master y audio_master.',
      'Usá el botón de previsualización de variables.',
      'Vinculá borradores como contexto.',
      'Guardá versiones.',
    ],
    related: ['generate', 'settings'],
  },
  {
    id: 'backups',
    title: 'Backups',
    category: 'Sistema',
    content: 'Configurá backups locales automáticos y remotos por SFTP o S3.',
    steps: [
      'Andá a /admin/backups.',
      'Agregá una config SFTP o S3.',
      'Activá el backup.',
      'Ejecutá manualmente para probar.',
      'Verificá el estado y errores.',
    ],
    related: ['settings'],
  },
  {
    id: 'security',
    title: 'Seguridad',
    category: 'Sistema',
    content: 'El panel requiere 2FA, limitación de intentos de login y audit logs. Cada usuario puede cambiar su propia contraseña desde Mi perfil.',
    steps: [
      'Asegurate de que todos los usuarios tengan 2FA configurado.',
      'Revisá /admin/users para gestionar accesos.',
      'Asigná roles con el principio de mínimo privilegio.',
      'Revisá /admin/audit-logs periódicamente.',
      'Pedí a cada usuario que actualice su contraseña desde /admin/profile.',
    ],
    related: ['usuarios', 'updates'],
  },
  {
    id: 'ads',
    title: 'Publicidad pagada (Ads)',
    category: 'Publicación',
    content: 'Gestioná campañas pagas en Meta, LinkedIn, X, TikTok y Pinterest: campañas, ad sets, audiencias, creativos, ads, métricas, boost de posts y optimización automática.',
    steps: [
      'Completá el onboarding en /admin/onboarding/ads.',
      'Conectá cuentas de ads en /admin/ad-accounts.',
      'Creá campañas, ad sets, creativos y ads en /admin/ads.',
      'Publicá en las plataformas con el botón Push.',
      'Sincronizá métricas y revisá el reporte combinado.',
    ],
    related: ['accounts', 'analytics'],
  },
  {
    id: 'wizards',
    title: 'Wizards de configuración',
    category: 'Configuración',
    content: 'Guías paso a paso para configurar marca, LLMs, email (notificaciones y canal de campañas), ads, MCP/SgChat, proveedores de contenido (plagiarism, research), SEO, WordPress, gramática, plantillas y cada red social. El progreso se guarda automáticamente.',
    steps: [
      'Andá a /admin/wizards.',
      'Elegí el wizard que necesitás.',
      'Seguí los pasos y completá los campos obligatorios.',
      'Guardá y finalizá.',
      'Retomá el wizard más tarde si es necesario.',
    ],
    related: ['settings', 'brand', 'accounts', 'plagiarism', 'research-citations', 'seo-assistant', 'email-channel', 'wordpress-connector', 'grammar', 'content-templates'],
  },
  {
    id: 'deploy',
    title: 'Build y deploy',
    category: 'Publicación',
    content: 'El deploy publica el contenido aprobado en los sitios web y cuentas sociales que tengas configurados, y luego compila y sube el sitio web. Es un asistente de 5 pasos: Contenido, Destinos, Build, Deploy y Publicar.',
    steps: [
      'Andá a /admin/deploy.',
      'Paso 1 (Contenido): elegí los borradores aprobados o publicaciones para republicar.',
      'Paso 2 (Destinos): elegí dónde publicar (sitios web, LinkedIn, X y demás cuentas conectadas).',
      'Paso 3 (Build): verificá que la compilación del sitio sea exitosa.',
      'Paso 4 (Deploy): confirmá la subida del sitio.',
      'Paso 5 (Publicar): publicá el contenido elegido y revisá el resultado en el histórico.',
    ],
    related: ['publish'],
  },
  {
    id: 'content-templates',
    title: 'Plantillas de contenido',
    category: 'Contenido',
    content: 'La biblioteca de plantillas acelera la creación de posts, artículos y emails con estructuras probadas por red, industria y objetivo.',
    steps: [
      'Andá a /admin/content-templates para gestionar plantillas.',
      'Usá los filtros de red, industria y objetivo para encontrar la plantilla ideal.',
      'En /admin/generate abrí el selector de plantillas.',
      'Completá las variables y previsualizá el prompt.',
      'Rellená el formulario y editá antes de generar.',
    ],
    related: ['generate', 'prompts'],
  },
  {
    id: 'grammar',
    title: 'Corrector gramatical',
    category: 'Contenido',
    content: 'El corrector usa LanguageTool self-hosted primario, con fallback a Ollama local y LanguageTool cloud. Marca errores en tiempo real en el editor WYSIWYG.',
    steps: [
      'Configurá el endpoint en /admin/grammar-config.',
      'Activá la revisión automática o usá el botón ABC✓ en el editor.',
      'Hacé clic en un subrayado para ver sugerencias y aplicar.',
      'Las comprobaciones se guardan vinculadas al borrador.',
    ],
    related: ['settings', 'generate'],
  },
  {
    id: 'brand-voice',
    title: 'Voz de marca',
    category: 'Contenido',
    content: 'Los perfiles de voz de marca permiten inyectar reglas de tono, palabras prohibidas y ejemplos en los prompts maestros para mantener la identidad consistente.',
    steps: [
      'Andá a /admin/brand-voice y creá un nuevo perfil.',
      'Completá palabras de tono, expresiones a evitar y frases representativas.',
      'Seleccioná borradores aprobados o publicados como ejemplos.',
      'Usá "Analizar ejemplos" para que la IA genere reglas automáticas.',
      'Revisá la vista previa del prompt inyectado.',
      'Activá el perfil para que se aplique a todas las generaciones.',
    ],
    related: ['brand', 'prompts', 'generate'],
  },
  {
    id: 'updates',
    title: 'Actualizaciones del sistema',
    category: 'Sistema',
    content: 'El panel puede actualizarse automáticamente desde /admin/settings/updates con verificación de firma y rollback.',
    steps: [
      'Andá a /admin/settings/updates.',
      'Forzá la búsqueda de updates.',
      'Revisá changelog y versión disponible.',
      'Aplicá el update o hacé rollback si falla.',
    ],
    related: ['settings'],
  },
  {
    id: 'server-settings',
    title: 'Configuración del servidor',
    category: 'Sistema',
    content: 'Desde /admin/server-settings se configura el servidor de releases y el canal de actualizaciones del panel sin editar .env. Los cambios se guardan en app_settings y aplican en caliente.',
    steps: [
      'Andá a /admin/server-settings (solo admin).',
      'Completá la URL del release server.',
      'Ingresá la clave pública Ed25519; se cifra en la base de datos.',
      'Elegí el canal de actualizaciones (stable, beta o edge).',
      'Usá el botón Test release para verificar conectividad.',
      'Guardá los cambios.',
    ],
    related: ['updates'],
  },
  {
    id: 'plagiarism',
    title: 'Verificación de originalidad',
    category: 'Contenido',
    content: 'El verificador de originalidad compara el borrador contra el corpus local, el contexto del sitio y fuentes web. Soporta DuckDuckGo Lite, SearxNG self-hosted y Copyleaks como fallback pago.',
    steps: [
      'Configurá los proveedores en /admin/settings/content-providers/plagiarism.',
      'Abrí un borrador en /admin/review/:id.',
      'Hacé clic en "Verificar originalidad".',
      'Revisá el score, las coincidencias resaltadas y las fuentes.',
      'Si es necesario, reescribí las frases con alta similitud.',
      'Guardá los cambios antes de publicar.',
    ],
    related: ['research-citations', 'review'],
  },
  {
    id: 'research-citations',
    title: 'Investigación y citas',
    category: 'Contenido',
    content: 'El asistente de investigación busca fuentes web y genera borradores con marcadores [citation:N]. Soporta SearxNG, DuckDuckGo, Tavily, SerpAPI y Firecrawl.',
    steps: [
      'Configurá los proveedores en /admin/settings/content-providers/research.',
      'Abrí un borrador y escribí la consulta en el panel de investigación.',
      'Hacé clic en "Investigar".',
      'Seleccioná las fuentes confiables y guardá las citas en APA o MLA.',
      'Usá "Generar borrador con citas" para insertar [citation:N].',
      'Revisá y ajustá las citas antes de publicar.',
    ],
    related: ['plagiarism', 'review'],
  },
  {
    id: 'email-channel',
    title: 'Canal de email',
    category: 'Canales y CMS',
    content: 'El canal de email permite enviar campañas desde el composer usando Brevo, Resend, Mailchimp (Mandrill), Reteia mailing o un servidor SMTP propio. Soporta A/B de asunto, audiencia manual, test y programación.',
    steps: [
      'Andá a /admin/email-configs y agregá un proveedor.',
      'Completá API key, remitente y opcionalmente endpoint.',
      'En el composer de un borrador aprobado, abrí la sección Canal Email.',
      'Escribí el asunto y variantes para A/B.',
      'Pegá la audiencia (una línea por destinatario).',
      'Enviá un test, programá la campaña o enviala ahora.',
      'Revisá el estado en el histórico de campañas.',
    ],
    related: ['publish', 'settings'],
  },
  {
    id: 'wordpress-connector',
    title: 'Conector WordPress',
    category: 'Canales y CMS',
    content: 'El conector WordPress publica borradores como posts usando la REST API y Application Passwords. Permite mapear categorías y tags por defecto.',
    steps: [
      'En WordPress, activá Application Passwords para el usuario (menú Usuarios → Perfil → Contraseñas de aplicación).',
      'Andá a /admin/wordpress-sites y agregá el sitio.',
      'Completá URL, usuario y Application Password.',
      'Configurá categoría y tags por defecto (IDs numéricos).',
      'Usá el botón Test para verificar la conexión.',
      'En el composer de un borrador aprobado, abrí la sección WordPress y publicá.',
    ],
    related: ['publish', 'settings'],
  },
  {
    id: 'seo-assistant',
    title: 'Asistente SEO',
    category: 'Contenido inteligente',
    content: 'El asistente SEO evalúa títulos, meta descriptions, headings, densidad de keywords, legibilidad y sugiere términos desde Google Search Console y DataForSEO.',
    steps: [
      'Configurá credenciales en /admin/seo-settings (GSC opcional, DataForSEO opcional).',
      'Andá a /admin/seo-assistant o usá el panel dentro de /admin/review.',
      'Seleccioná un borrador e ingresá la keyword principal.',
      'Revisá el score, recomendaciones y sugerencias.',
      'Guardá el análisis para comparar versiones.',
    ],
    related: ['review', 'engagement-predictor'],
  },
  {
    id: 'seo-editor',
    title: 'Editor SEO del blog',
    category: 'Contenido inteligente',
    content: 'El editor SEO permite optimizar los posts publicados del blog: título SERP (50-60 caracteres), meta description (150-160), URL canónica, imagen Open Graph y noIndex. Incluye vista previa SERP en tiempo real y puntuación con recomendaciones.',
    steps: [
      'Andá a /admin/seo-editor (menú Revisar → Editor SEO).',
      'Seleccioná un post de la lista.',
      'Ajustá el título SERP, meta description, canonical, imagen OG y noIndex.',
      'Usá "Evaluar" para ver el score y las recomendaciones antes de guardar.',
      'Guardá: los cambios se escriben en el frontmatter del post y se reflejan en el sitio al publicar.',
    ],
    related: ['seo-assistant', 'publish'],
  },
  {
    id: 'engagement-predictor',
    title: 'Predicción de engagement',
    category: 'Contenido inteligente',
    content: 'El predictor estima el rendimiento de un borrador combinando reglas de red/longitud, histórico de publicaciones, similitud de embeddings con posts top y opcionalmente scoring por LLM local o vía OpenRouter.',
    steps: [
      'En /admin/review, el score aparece automáticamente debajo del panel SEO.',
      'En /admin/ab-tests, cada variante muestra su predicción.',
      'Revisá el top suggestion para ajustar el contenido.',
      'Configurá predictor_ollama_enabled o predictor_openrouter_enabled en app_settings para activar el scoring por LLM.',
    ],
    related: ['seo-assistant', 'review'],
  },
  {
    id: 'collision-locks',
    title: 'Bloqueos de edición en equipo',
    category: 'Seguridad',
    content: 'El panel detecta cuando dos usuarios intentan editar el mismo borrador, campaña o responder el mismo mensaje del inbox. Si otro usuario tiene el lock activo, se muestra un banner y se bloquean las acciones de guardar/aprobar.',
    steps: [
      'Abrí un borrador en /admin/review/:id o un mensaje en /admin/inbox/:id.',
      'El panel adquiere un lock automáticamente al entrar en edición.',
      'Si otro usuario ya lo está editando, aparece el banner "Editando por ..." o "Alguien más está respondiendo".',
      'Mientras estés en la página, el navegador envía un heartbeat cada 60 segundos para mantener el lock.',
      'El lock se libera al guardar, cancelar, cerrar la pestaña o al expirar el TTL.',
    ],
    related: ['review', 'security'],
  },
  {
    id: 'repurposing',
    title: 'Reutilizar contenido con IA',
    category: 'Contenido',
    content: 'El repurposing toma un borrador largo, artículo, URL, PDF, imagen o video y genera variantes de caption adaptadas a cada red social, con scoring de calidad y edición antes de guardar.',
    steps: [
      'Abrí el detalle de un borrador aprobado en /admin/review/:id o desde la lista de borradores.',
      'Hacé clic en "Reutilizar para redes".', // CW-202: button label in the draft detail is "Reutilizar para redes" (pre-CW-186: "Repurpose").
      'Seleccioná el contenido fuente, redes objetivo, tono y longitud.',
      'Generá las variantes y revisá el score de calidad de cada una.',
      'Editá, aprobá o rechazá cada variante.',
      'Guardá las variantes aprobadas como borradores hijos vinculados por asset_relations.',
    ],
    related: ['generate', 'review', 'content-templates'],
  },
  {
    id: 'omni-seguimiento',
    title: 'Seguimiento del Centro omnicanal',
    category: 'Contenido',
    content: 'El Centro omnicanal (/admin/omni) abre por defecto en la pestaña Seguimiento: una lista unificada con todos los borradores omnicanal, sus publicaciones y las piezas del canal Email entregadas al Mailing Studio. Cada fila muestra el estado en lenguaje humano y la acción sugerida para avanzar.',
    steps: [
      'Entrá a Crear → Centro omnicanal (/admin/omni): Seguimiento es la pestaña por defecto, sin parámetros en la URL.',
      'Leé la columna Estado en lenguaje humano: 📝 Borrador falta que lo apruebes; 👍 Aprobado espera que elijas cuándo sale; 🕐 Programado muestra fecha y hora; ✅ Publicado ya salió.',
      'Si ves ❌ Falló, tocá Revisar para ver el motivo (token vencido o cuenta desconectada), corregí la cuenta y reprogramá.',
      '📬 Entregado al Mailing Studio son las piezas del canal Email: abrilas desde ahí para convertirlas en campaña.',
      'Usá el filtro por estado o la búsqueda para encontrar una pieza; los filtros se conservan al cambiar de pestaña.',
    ],
    related: ['publish', 'repurposing', 'review'],
  },
  {
    id: 'configuracion-inicial',
    title: 'Configuración inicial (checklist)',
    category: 'Básico',
    content: 'La card Configuración inicial del dashboard (/admin) muestra el porcentaje de setup completado, con una barra de progreso y un link Completar → por cada paso pendiente. Los mismos 7 pasos aparecen como banner en Configurar → Asistentes guiados (/admin/wizards), donde cada tarjeta lleva un chip ✓ Listo o pendiente.',
    steps: [
      'Abrí el dashboard (/admin) y mirá la card Configuración inicial: el porcentaje y la barra indican cuánto falta.',
      'Los 7 pasos son: datos de la empresa, logo y colores de marca, proveedor de IA conectado, al menos una red social, envío de emails, conocimiento de marca y sitio web conectado.',
      'Tocá Completar → en cada pendiente: te lleva al asistente guiado o a la pantalla correspondiente.',
      'Seguí el avance también en Configurar → Asistentes guiados (/admin/wizards): cada tarjeta muestra un chip ✓ Listo o pendiente.',
      'El link ¿Cómo? de cada ítem abre la ayuda contextual con la guía de ese paso.',
    ],
    related: ['getting-started', 'wizards', 'brand'],
  },
  {
    id: 'busqueda-global',
    title: 'Búsqueda global y acciones rápidas (Ctrl+K)',
    category: 'Ayuda',
    content: 'El buscador de la barra superior, con el placeholder ¿Qué querés hacer? (Ctrl+K), busca en la documentación de ayuda y te deja ir a cualquier sección del menú sin navegar: la sección Acciones sugiere hasta 8 destinos, filtrados por nombre y sinónimos en español.',
    steps: [
      'Presioná Ctrl+K (o tocá el buscador de la barra superior) para abrir la búsqueda global.',
      'Escribí lo que querés hacer con tus palabras: la sección Acciones filtra los ítems del menú por nombre y sinónimos, ignorando tildes y mayúsculas.',
      'Navegá los resultados con las flechas ↑ ↓ y confirmá con Enter; Escape cierra el buscador.',
      'Si ninguna acción calza, la sección de contenido te lleva a las guías y documentación del panel.',
    ],
    related: ['settings', 'getting-started'],
  },
  {
    id: 'product-tour',
    title: 'Tour interactivo del panel',
    category: 'Ayuda',
    content: 'El tour guía paso a paso a nuevos usuarios por las secciones principales del panel (sidebar, composer, calendario, revisión). Se inicia automáticamente en el primer login y puede reiniciarse desde el menú de Ayuda.',
    steps: [
      'Al ingresar por primera vez, el panel detecta que no completaste el tour y lo inicia automáticamente.',
      'Seguí los pasos resaltados: sidebar, composer, calendario, revisión.',
      'Completá el tour para marcarlo como finalizado.',
      'Para volver a verlo, andá a Ayuda → Reiniciar tour.',
      'El contenido del tour está disponible en español e inglés según el idioma del usuario.',
    ],
    related: ['tutorials', 'getting-started'],
  },
  {
    id: 'case-studies',
    title: 'Casos de éxito y testimonios',
    category: 'Marketing',
    content: 'Administrá casos de éxito desde /admin/marketing/case-studies. Cada caso incluye cliente, industria, desafío, solución, resultados, testimonio, logo y URL. Los destacados se muestran en la landing de Reteia.',
    steps: [
      'Andá a /admin/marketing/case-studies.',
      'Creá un nuevo caso de estudio completando título, cliente, industria, desafío, solución y resultados.',
      'Agregá un testimonio/quote, logo y URL opcional.',
      'Marcá como featured los que querés mostrar en la landing.',
      'Revisá la sección de casos de éxito en /reteia.',
      'Ocultá la sección si aún no hay testimonios reales.',
    ],
    related: ['brand', 'deploy'],
  },
  {
    id: 'telegram',
    title: 'Configurar Telegram',
    category: 'Redes sociales',
    content: 'Telegram se conecta mediante un bot creado con @BotFather. Necesitás el bot token y el chat ID del canal o grupo donde el bot sea administrador.',
    steps: [
      'Creá un bot con @BotFather y copiá el token.',
      'Agregá el bot como administrador de un canal o grupo.',
      'Obtené el chat ID (username público o ID numérico con -100).',
      'Andá a /admin/telegram y cargá la cuenta.',
      'Usá el botón Test conexión para verificar.',
    ],
    related: ['accounts', 'publish'],
  },
  {
    id: 'reddit',
    title: 'Configurar Reddit',
    category: 'Redes sociales',
    content: 'Reddit usa el flujo OAuth para apps instaladas. Solo necesitás el Client ID y una Redirect URI exacta; no se usa client secret.',
    steps: [
      'Habilitá REDDIT_ENABLED, REDDIT_CLIENT_ID y REDDIT_REDIRECT_URI en el .env.',
      'Creá una app de tipo installed app en Reddit → Apps.',
      'Pegá la Redirect URI exacta y copiá el Client ID.',
      'Andá a /admin/reddit e iniciá el OAuth.',
      'Autorizá la app y probá la conexión.',
    ],
    related: ['accounts', 'publish'],
  },
  {
    id: 'twitch',
    title: 'Configurar Twitch',
    category: 'Redes sociales',
    content: 'El conector de Twitch permite publicar en el chat del canal, crear clips y consultar el estado del stream. Requiere Client ID y Client Secret de Twitch Developer Console.',
    steps: [
      'Registrá una app en Twitch Developer Console.',
      'Configurá TWITCH_CLIENT_ID, TWITCH_CLIENT_SECRET y TWITCH_REDIRECT_URI en el .env.',
      'Andá a /admin/twitch y conectá la cuenta.',
      'Autorizá los scopes solicitados.',
      'Probá conexión, chat, clips y estado del stream.',
    ],
    related: ['accounts', 'publish'],
  },
  {
    id: 'tutorials',
    title: 'Tutoriales en video',
    category: 'Ayuda',
    content: 'La biblioteca de tutoriales agrupa videos cortos paso a paso. Guarda tu progreso automáticamente y recomienda contenido según tu rol.',
    steps: [
      'Andá a /admin/tutorials desde el menú Tutoriales.',
      'Elegí un video de la biblioteca.',
      'Mirá el video; el progreso se guarda solo.',
      'Si sos admin, creá o edit tutoriales desde /admin/tutorials/new.',
    ],
    related: ['product-tour', 'getting-started'],
  },
  {
    id: 'coediting',
    title: 'Co-edición en tiempo real',
    category: 'Workflow',
    content: 'La co-edición permite que varios usuarios editen el mismo borrador simultáneamente mostrando cursores remotos, cambios de campos y locks de colisión.',
    steps: [
      'Abrí un borrador en /admin/review/:id.',
      'El navegador se conecta automáticamente por SSE.',
      'Vé cursores de otros editores y sus cambios en tiempo real.',
      'Los locks de colisión evitan pisar cambios.',
    ],
    related: ['review', 'collision-locks'],
  },
  {
    id: 'capacitor',
    title: 'App nativa con Capacitor',
    category: 'Ayuda',
    content: 'Capacitor envuelve la PWA del panel para generar apps nativas de Android e iOS sin reescribir la interfaz. Requiere Android Studio o Xcode según la plataforma.',
    steps: [
      'Configurá PANEL_URL, CAPACITOR_APP_ID y CAPACITOR_APP_NAME en el .env.',
      'Ejecutá bash scripts/build-capacitor.sh.',
      'Abrí android/ en Android Studio o ios/ en Xcode.',
      'Compilá y distribuís como cualquier app nativa.',
    ],
    related: ['tutorials', 'deploy'],
  },
  {
    id: 'modules',
    title: 'Módulos y funciones on/off',
    category: 'Configuración',
    content: 'Reteia es modular: activá solo las funciones que tu equipo necesita y el resto desaparece del menú sin perder datos. Hay presets listos (Esencial, Estándar, Avanzado, Total) y un wizard que te sugiere uno según tu tamaño y objetivo. Ocho funciones del núcleo (usuarios, marca, conocimiento, creador IA, calendario, blog, ayuda y licencia) no se pueden apagar.',
    steps: [
      'Andá a Configurar → Módulos (/admin/modules).',
      'Elegí un preset con un clic o marcá las funciones una por una.',
      'Alternativa guiada: abrí el wizard de módulos (/admin/wizard/modules).',
      'Guardá: el cambio es inmediato y reversible en cualquier momento.',
    ],
    related: ['wizards', 'settings', 'agentic-runtime'],
  },
  {
    id: 'agentic-runtime',
    title: 'Modo agentes autónomos',
    category: 'IA',
    content: 'El modo agentes autónomos (módulo agentic_runtime) deja que la IA ejecute cadenas de pasos sola (investigar, redactar, decidir) con un tope de presupuesto. Si algo falla o se acaba el presupuesto, la tarea se pausa y te avisa: nunca publica a medias. Viene apagado de fábrica y ningún preset lo activa.',
    steps: [
      'Activá el módulo en Configurar → Módulos (/admin/modules), grupo Inteligencia artificial.',
      'Definí tus goals en Agentes → Goals (/admin/agentic/new).',
      'Elegí el perfil de autonomía: Conservador, Equilibrado o Máxima.',
      'Los pasos sensibles frenan en la bandeja de aprobaciones hasta que un humano decida.',
    ],
    related: ['modules', 'agentic-approvals', 'goals'],
  },
  {
    id: 'rag-hybrid',
    title: 'Búsqueda híbrida del contexto (RAG)',
    category: 'IA',
    content: 'El módulo rag_hybrid mejora la búsqueda de información de tu sitio web que la IA usa al generar contenido: combina la similitud de significado de los embeddings con el ranking clásico por palabras exactas (BM25), fusiona ambos y re-ordena los mejores resultados con IA. Si el re-ordenamiento falla, se usa el orden fusionado: la generación nunca se rompe. Viene apagado de fábrica y ningún preset lo activa.',
    steps: [
      'Activá el módulo en Configurar → Módulos (/admin/modules), grupo Inteligencia artificial, o el toggle "Búsqueda híbrida (BM25 + vectorial)" en Configurar → Inteligencia artificial → Proveedores de IA → Contexto del sitio web.', // CW-202: real sidebar path is "Configurar → Inteligencia artificial → Proveedores de IA".
      'Dale a "Actualizar contexto RAG" para reindexar tu sitio con fingerprint de modelo (conviene hacerlo igual cada tanto).',
      'Generá contenido como siempre: con el módulo activo, el contexto que llega a la IA pasa por la búsqueda híbrida.',
      'Si algo no convence, desactivá el módulo: volvés al comportamiento anterior en el acto.',
    ],
    related: ['modules', 'agentic-runtime', 'settings'],
  },
  {
    id: 'graphrag',
    title: 'Grafo de conocimiento (GraphRAG)',
    category: 'IA',
    content: 'El grafo de conocimiento (módulo graphrag) convierte tu conocimiento de marca en un grafo de entidades y relaciones: la IA extrae triples (sujeto, predicado, objeto) de textos que le pegues y los carga en el grafo, uniendo variantes de un mismo nombre ("Fibra Óptica" y "fibra optica" quedan en una sola entidad. La búsqueda local arranca de las entidades que coinciden con tu consulta y expande por conexiones multi-salto (de 1 a 3), mostrando el subgrafo con pesos y los fragmentos fuente. Cada empresa ve solo su propio grafo. Viene apagado de fábrica y ningún preset lo activa.',
    steps: [
      'Activá el módulo en Configurar → Módulos (/admin/modules), grupo Inteligencia artificial.',
      'Abrí Configurar → Inteligencia artificial → Grafo de conocimiento (/admin/knowledge/graph).',
      'Pegá un texto en "Extraer del texto" para que la IA cargue triples en el grafo.',
      'Usá "Buscar en el grafo" con la profundidad de saltos que quieras (1 a 3) para explorar relaciones directas e indirectas.',
    ],
    related: ['rag-hybrid', 'modules', 'prompts'],
  },
  {
    id: 'evals',
    title: 'Evaluaciones de IA',
    category: 'IA',
    content: 'Las evaluaciones miden la calidad de los textos que genera la IA con un "juez" automático: cargás casos de prueba (un pedido típico de contenido y lo que esperás de la respuesta), ejecutás la evaluación y el panel genera varias respuestas por caso, las puntúa de 0 a 1 con veredicto PASS/FAIL y guarda cada corrida. Un caso aprueba solo si sale bien en todas las corridas (pass^k): con una sola falla, el caso no pasa. Viene apagado de fábrica y ningún preset lo activa.',
    steps: [
      'Activá el módulo en Configurar → Módulos (/admin/modules), grupo Inteligencia artificial.',
      'Andá a Revisar y publicar → Evaluaciones (/admin/evals) y creá casos de prueba con el pedido y las expectativas.',
      'Ejecutá la evaluación eligiendo cuántas corridas por caso (k) y el canal.',
      'Revisá la tabla: cada caso muestra su último puntaje, el veredicto y cuántas corridas hizo.',
      'Si un caso falla, leé las razones del juez y ajustá las instrucciones o el conocimiento de marca.',
    ],
    related: ['rag-hybrid', 'modules', 'llm-config'],
  },
  {
    id: 'tot-planner',
    title: 'Planificación con alternativas (árbol de planes)',
    category: 'IA',
    content: 'El módulo tot_planner mejora la forma en que un agente autónomo arma su plan: en lugar de pedir un único plan, pide varias alternativas al modelo, las compara con una regla fija (menos pasos, menos costo y menos riesgo puntúan mejor), descarta las que quedan por debajo del umbral y profundiza solo en la mejor. Si el modelo falla o el formato se rompe, el sistema vuelve al planificador de siempre sin perder el objetivo. Viene apagado de fábrica y ningún preset lo activa.',
    steps: [
      'Activá el módulo en Configurar → Módulos (/admin/modules), grupo Inteligencia artificial.',
      'Corré un objetivo con agentes autónomos: el plan pasará por las alternativas y la poda.',
      'Si algo sale mal, el planificador clásico toma el control automáticamente.',
    ],
    related: ['modules', 'agentic-runtime', 'prompts'],
  },
  {
    id: 'reflexion',
    title: 'Aprendizaje del revisor (reflexión)',
    category: 'IA',
    content: 'El módulo reflexion hace que el revisor de contenido recuerde en qué se equivocó antes: cuando una pieza necesita correcciones o falla con razones concretas, el sistema guarda una lección breve ("no usar ese tono para ese canal", "ese dato requiere cita") y la tiene en cuenta al revisar la próxima pieza del mismo cliente. Solo aprende de correcciones reales: una pieza aprobada de entrada no genera lecciones, y el aprendizaje nunca cambia un veredicto ya emitido. Guarda como máximo las 5 lecciones más recientes. Viene apagado de fábrica y ningún preset lo activa.',
    steps: [
      'Activá el módulo en Configurar → Módulos (/admin/modules), grupo Inteligencia artificial.',
      'Dejá que el revisor trabaje en ciclos con correcciones: las lecciones se acumulan solas.',
      'Si el modelo que genera lecciones falla, el revisor sigue funcionando igual que antes.',
    ],
    related: ['modules', 'tot-planner', 'prompts'],
  },
  {
    id: 'observabilidad',
    title: 'Observabilidad (trazas de IA)',
    category: 'IA',
    content: 'El módulo observabilidad registra en un archivo local cada llamada al modelo, cada herramienta que usa un agente y cada corrida, con su modelo, tokens y tiempo. La pantalla de observabilidad muestra las trazas recientes, el costo estimado por cliente y la latencia típica (p50/p95). Es de solo lectura: no cambia cómo funciona nada y, apagado, no agrega ningún trabajo al sistema. Cada cliente ve solo sus propias trazas. Viene apagado de fábrica y ningún preset lo activa.',
    steps: [
      'Activá el módulo en Configurar → Módulos (/admin/modules), grupo Inteligencia artificial.',
      'Abrí la pantalla de observabilidad (enlace desde el módulo o preguntá en la búsqueda "trazas").',
      'Revisá las trazas recientes, el costo por cliente y los tiempos p50/p95.',
    ],
    related: ['modules', 'evals', 'llm-config'],
  },
  {
    id: 'tool-intent_guard',
    title: 'Permisos de herramientas por intención',
    category: 'IA',
    content: 'El módulo tool_intent_guard limita qué herramientas puede usar un agente según lo que está haciendo: una corrida que genera contenido no puede tocar las de publicar, y ninguna corrida puede usar las de gestión de la plataforma ni las de credenciales. Si un agente intenta usar una herramienta que no le corresponde, la acción se bloquea, queda registrada y la corrida escala a revisión. La intención se guarda con la corrida, así que al reanudarla no cambian sus permisos. Viene apagado de fábrica y ningún preset lo activa.',
    steps: [
      'Activá el módulo en Configurar → Módulos (/admin/modules), grupo Inteligencia artificial.',
      'Los agentes autónomos quedan limitados a las herramientas de su intención automáticamente.',
      'Si querés ampliar los permisos, pedile al administrador que ajuste el mapa de intenciones.',
    ],
    related: ['modules', 'agentic-runtime', 'security'],
  },
  {
    id: 'lora-adapters',
    title: 'Ajuste fino de marca (adapters LoRA)',
    category: 'IA',
    content: 'El módulo lora_adapters prepara un modelo afinado al tono de tu marca sin entrenar nada en el servidor: el panel arma un conjunto de entrenamiento desde tus aprobaciones y rechazos de borradores (qué pediste, qué te gustó y qué no), te genera el script para entrenar en una GPU (Google Colab gratis o una placa local) y te deja registrar el archivo entrenado para usarlo con Ollama. Cada cliente ve solo sus propios datos. Viene apagado de fábrica y ningún preset lo activa.',
    steps: [
      'Activá el módulo en Configurar → Módulos (/admin/modules), grupo Inteligencia artificial.',
      'Abrí Configurar → Proveedores de IA → Ajuste fino (adapters) y exportá el conjunto de entrenamiento cuando tengas al menos 20 pares de aprobado/rechazado.',
      'Entrená con el script en Google Colab (GPU gratuita) y descargá el archivo del modelo.',
      'Registrá el archivo en la misma pantalla para usarlo con Ollama.',
    ],
    related: ['modules', 'llm-config', 'brand'],
  },
  {
    id: 'slm-precompress',
    title: 'Pre-compresión con IA local (ahorro de tokens)',
    category: 'IA',
    content: 'El módulo slm_precompress ahorra tokens de pago al generar contenido: antes de llamar a la IA principal (la que cobra por token), un modelo chico de tu servidor local (Ollama) resume el contexto de tu sitio web en una síntesis breve, y la IA principal recibe solo ese resumen. Si Ollama está apagado, no responde o falla, el panel usa el contexto completo como siempre: no se rompe nada y no ves ningún error. Viene apagado de fábrica y ningún preset lo activa.',
    steps: [
      'Activá el módulo en Configurar → Módulos (/admin/modules), grupo Inteligencia artificial, o desde el wizard "Funciones avanzadas de IA".',
      'Asegurate de tener Ollama configurado como proveedor local (si no, la función no hace nada: se usa el contexto completo).',
      'Generá contenido como siempre: no cambia nada visible en pantalla.',
      'Para comprobar el ahorro, mirá los tokens de entrada en la pantalla de observabilidad si tenés ese módulo activo.',
      'Si querés volver atrás, desactivá el módulo: el comportamiento vuelve al anterior en el acto.',
    ],
    related: ['modules', 'rag-hybrid', 'llm-config'],
  },
  {
    id: 'agentic-approvals',
    title: 'Bandeja de aprobaciones de agentes',
    category: 'IA',
    content: 'Cuando un paso de un agente necesita visto bueno humano (publicaciones, cambios de funciones protegidas, guardrails), la corrida se pausa y aparece acá. Podés aprobar, rechazar o corregir el artefacto a mano antes de seguir. Todo queda auditado con quién decidió.',
    steps: [
      'Andá a Agentes → Aprobaciones (/admin/agentic/approvals).',
      'Revisá el artefacto del paso pausado (texto, propuesta o resultado).',
      'Aprobá, rechazá o editá a mano y guardá.',
      'Reanudá la corrida desde la misma bandeja para que siga.',
    ],
    related: ['agentic-runtime', 'goals'],
  },
  {
    id: 'tenants',
    title: 'Empresas (tenants)',
    category: 'Plataforma',
    content: 'Las empresas son los espacios de trabajo de tus clientes. Solo el dueño las gestiona: alta, edición de nombre/partner, suspensión y reactivación. Nunca se borran: una suspendida conserva sus datos. Los agentes de IA también pueden proponer estos cambios, pero la creación, suspensión y reactivación siempre frenan en la bandeja de aprobaciones hasta que una persona decida.',
    steps: [
      'Andá a Plataforma → Empresas (/admin/tenants).',
      'Creá una empresa nueva con "Crear empresa" o editá una existente.',
      'Para pausarla usá "Suspender"; para volver a habilitarla, "Reactivar".',
      'Las propuestas de agentes las resolvés en Agentes → Aprobaciones (/admin/agentic/approvals).',
    ],
    related: ['agentic-approvals', 'modules'],
  },
  {
    id: 'goals',
    title: 'Goals del runtime agentico',
    category: 'IA',
    content: 'Un goal es un objetivo de alto nivel ("publicar 3 posts sobre WiFi 7 esta semana") que el planner descompone en pasos concretos con IA. Cada ejecución es una corrida auditable: plan, pasos, costo y decisiones humanas quedan registrados.',
    steps: [
      'Creá un goal desde Agentes → Goals → Nuevo (/admin/agentic/new).',
      'Revisá y editá el plan propuesto por el planner.',
      'Ejecutalo: la corrida corre con tu LLM configurado y tope de presupuesto.',
      'Seguila en el detalle del goal (/admin/agentic) y resolvé los gates en la bandeja.',
    ],
    related: ['agentic-runtime', 'agentic-approvals'],
  },
  {
    id: 'email-providers',
    title: 'Proveedores de email',
    category: 'Email',
    content: 'Los proveedores de email son los servicios que el panel usa para enviar correos (notificaciones internas y campañas). En /admin/email-configs ves la lista completa: cada uno tiene nombre, proveedor, remitente y un interruptor para activarlo o pausarlo. Podés marcar uno como predeterminado.',
    steps: [
      'Andá a Configurar → Email, o entrá directo a /admin/email-configs.',
      'Tocá «Cargá la primera» o el enlace para crear un proveedor nuevo.',
      'Completá el nombre, el proveedor (Brevo, Resend, Mailchimp, Reteia mailing, etc.), la API key, el email remitente y el nombre del remitente.',
      'Marcá «Activo» para usarlo y «Predeterminado» si querés que sea el que se usa por defecto.',
      'Guardá y verificá que aparezca en la lista con su interruptor encendido.',
      'Si el campo de API key queda vacío al editar, se conserva la clave guardada anteriormente.',
    ],
    related: ['email-channel', 'settings'],
  },
  {
    id: 'multimedia',
    title: 'Imagen, video y audio',
    category: 'Multimedia',
    content: 'La categoría Multimedia agrupa los servicios que generan imágenes, videos y audios con IA. Cada servicio se configura por separado (proveedor, endpoint, API key y modelo) y tiene su propio interruptor para activarlo o pausarlo. El panel también verifica que ffmpeg esté instalado en el servidor, que es el programa que procesa video.',
    steps: [
      'Andá a Configurar → Panel de control (/admin/settings) y tocá la tarjeta Multimedia, o entrá directo a /admin/image-configs.',
      'Para imágenes: cargá un servicio en /admin/image-configs con su proveedor, endpoint, API key y modelo.',
      'Para videos: hacé lo mismo en /admin/video-configs.',
      'Para audios: hacé lo mismo en /admin/audio-configs.',
      'Activá cada servicio con su interruptor y marcá uno como predeterminado por tipo.',
      'Para video, verificá el estado de ffmpeg en /admin/settings/media; si falta, ejecutá scripts/check-ffmpeg.sh en el servidor.',
    ],
    related: ['media-settings', 'generate', 'settings'],
  },
  {
    id: 'usuarios',
    title: 'Usuarios y roles',
    category: 'Usuarios y roles',
    content: 'Desde /admin/users gestionás quién entra al panel y qué puede hacer. Cada usuario tiene un rol, y cada rol acumula permisos (ver, crear, editar, publicar). La regla de oro es dar a cada persona solo los permisos que necesita: así evitás publicaciones o borrados accidentales.',
    steps: [
      'Andá a Configurar → Panel de control (/admin/settings) y tocá la tarjeta Usuarios y roles, o entrá directo a /admin/users.',
      'Creá el usuario con «Nuevo usuario»: definí nombre de usuario, contraseña inicial y rol.',
      'Revisá los roles disponibles y los permisos de cada uno antes de asignar.',
      'Pedile a cada usuario que active la verificación en dos pasos (2FA) desde su perfil (/admin/profile) y que cambie su contraseña inicial.',
      'Revisá periódicamente la lista: si alguien no trabaja más con vos, desactivá su acceso.',
      'Para saber quién hizo qué, mirá el registro de actividad en /admin/audit-logs.',
    ],
    related: ['security', 'settings'],
  },
  {
    id: 'sistema',
    title: 'Sistema',
    category: 'Sistema',
    content: 'La categoría Sistema concentra los ajustes generales del panel: parámetros de la aplicación, actualizaciones del sistema, configuración del servidor de releases y backups. Son opciones avanzadas: tocá solo lo que entiendas, y si tenés dudas consultá la ayuda de cada pantalla antes de guardar.',
    steps: [
      'Andá a Configurar → Panel de control (/admin/settings) y tocá la tarjeta Sistema (aparece en el modo Avanzado), o entrá directo a /admin/system.',
      'En /admin/app-settings ajustá los parámetros generales de la aplicación.',
      'En /admin/settings/updates buscá y aplicá actualizaciones del panel con opción de rollback.',
      'En /admin/server-settings configurá el servidor de releases y el canal de actualizaciones (stable, beta o edge).',
      'En /admin/backups configurá copias de seguridad locales o remotas (SFTP o S3) y probalas con una corrida manual.',
    ],
    related: ['updates', 'server-settings', 'backups', 'settings'],
  },
  {
    id: 'cumplimiento',
    title: 'Cumplimiento y protección de datos',
    category: 'Cumplimiento',
    content: 'La categoría Cumplimiento te ayuda a cuidar los datos personales que maneja el panel: políticas de retención (cuánto tiempo se guarda cada dato), exportación de datos y verificaciones automáticas de cumplimiento. Es la sección para revisar antes de responder a un cliente que pide ver, corregir o borrar sus datos.',
    steps: [
      'Andá a Configurar → Panel de control (/admin/settings) y tocá la tarjeta Cumplimiento (aparece en el modo Avanzado), o entrá directo a /admin/gdpr.',
      'En /admin/gdpr/retention definí políticas de retención: tabla de datos, días de guardado, propósito y si el borrado es automático.',
      'En /admin/gdpr/exports generá y descargá exportaciones de datos personales cuando un usuario lo pida.',
      'En /admin/compliance revisá las verificaciones automáticas y los conteos de datos personales detectados.',
      'Si un usuario pide borrar sus datos, verificá primero qué política de retención aplica antes de eliminar.',
    ],
    related: ['sistema', 'settings'],
  },
  {
    id: 'enlaces-oficiales',
    title: 'Enlaces oficiales de cada integración',
    category: 'Configuración',
    content: `Acá están los enlaces oficiales para crear las credenciales (API keys, Client ID/Secret y tokens) de cada servicio que se puede conectar al panel. Son los sitios de cada proveedor, no tutoriales de terceros: abrí el enlace oficial, creá la credencial y pegala en el campo correspondiente del panel. Cada pantalla de configuración muestra el mismo enlace junto al campo de la credencial, y debajo de cada integración te contamos para qué sirve dentro del panel.`,
    steps: [
      'Elegí la integración que querés configurar y abrí su enlace oficial de la lista de abajo (siempre es el sitio del proveedor).',
      'Iniciá sesión en ese sitio con tu cuenta y creá la credencial que te pide el panel: puede ser una API key, un par Client ID / Client Secret o un token, según la integración.',
      'Volvé al panel y pegala en el campo de la pantalla de configuración de esa integración: al lado del campo vas a ver el mismo enlace «Documentación oficial» por si lo necesitás de nuevo.',
      'Probá la conexión con el botón de test de esa pantalla; si falla, revisá la guía completa que está linkeada en el tutorial de cada asistente.',
    ],
    related: ['llm-config', 'accounts', 'email-providers', 'ads', 'wizards'],
    links: OFFICIAL_DOC_LINKS.map(l => ({ label: l.integration, url: l.url, hint: l.purpose })),
  },
];

/**
 * HELP_CHECKLISTS - Onboarding and advanced setup checklists shown in the help panel.
 */
export const HELP_CHECKLISTS: HelpChecklist[] = [
  {
    key: 'initial-setup',
    title: 'Configuración inicial',
    items: [
      { key: 'brand', label: 'Configurar marca', actionUrl: '/admin/brand' },
      { key: 'llm', label: 'Configurar proveedor LLM', actionUrl: '/admin/settings/llm' },
      { key: 'image', label: 'Configurar generación de imágenes', actionUrl: '/admin/image-configs' },
      { key: 'social', label: 'Conectar al menos una red social', actionUrl: '/admin/community' },
      { key: 'users', label: 'Configurar usuarios y roles', actionUrl: '/admin/users' },
    ],
  },
  {
    key: 'content-pipeline',
    title: 'Pipeline de contenido',
    items: [
      { key: 'prompts', label: 'Revisar prompts maestros', actionUrl: '/admin/prompts' },
      { key: 'generate', label: 'Generar primer borrador', actionUrl: '/admin/generate' },
      { key: 'review', label: 'Aprobar un borrador', actionUrl: '/admin/review' },
      { key: 'publish', label: 'Publicar o agendar', actionUrl: '/admin/deploy' },
      { key: 'analytics', label: 'Revisar métricas', actionUrl: '/admin/analytics' },
    ],
  },
  {
    key: 'advanced',
    title: 'Configuración avanzada',
    items: [
      { key: 'rag', label: 'Actualizar contexto RAG del sitio', actionUrl: '/admin/knowledge' },
      { key: 'backups', label: 'Configurar backup remoto', actionUrl: '/admin/backups' },
      { key: 'email', label: 'Configurar notificaciones por email', actionUrl: '/admin/email' },
      { key: 'email-channel', label: 'Configurar canal de email', actionUrl: '/admin/email-configs' },
      { key: 'wordpress-connector', label: 'Conectar sitio WordPress', actionUrl: '/admin/wordpress-sites' },
      { key: 'agents', label: 'Probar agentes IA', actionUrl: '/admin/agents' },
      { key: 'content-providers', label: 'Configurar proveedores de contenido', actionUrl: '/admin/settings/content-providers' },
      { key: 'seo-assistant', label: 'Configurar asistente SEO', actionUrl: '/admin/seo-settings' },
      { key: 'engagement-predictor', label: 'Revisar predicción de engagement en borradores', actionUrl: '/admin/review' },
      { key: 'brand-voice', label: 'Configurar voz de marca', actionUrl: '/admin/brand-voice' },
      { key: 'collision-locks', label: 'Probar bloqueos de edición en equipo', actionUrl: '/admin/review' },
      { key: 'repurposing', label: 'Reutilizar un borrador para varias redes', actionUrl: '/admin/review' },
      { key: 'product-tour', label: 'Completar el tour interactivo', actionUrl: '/admin/help' },
      { key: 'case-studies', label: 'Cargar un caso de éxito', actionUrl: '/admin/marketing/case-studies' },
      { key: 'modules', label: 'Elegir funciones con el wizard de módulos', actionUrl: '/admin/wizard/modules' },
    ],
  },
];

/**
 * getHelpTopic - Look up a help topic by its unique identifier.
 * @param id - Topic identifier.
 * @returns The matching HelpTopic or undefined if not found.
 */
export function getHelpTopic(id: string): HelpTopic | undefined {
  return HELP_TOPICS.find(t => t.id === id);
}

/**
 * getHelpTopicsByCategory - Group all help topics by their category label.
 * @returns Record mapping category names to ordered topic arrays.
 */
export function getHelpTopicsByCategory(): Record<string, HelpTopic[]> {
  const result: Record<string, HelpTopic[]> = {};
  for (const topic of HELP_TOPICS) {
    result[topic.category] = result[topic.category] || [];
    result[topic.category].push(topic);
  }
  return result;
}

/**
 * getHelpChecklist - Look up an onboarding checklist by key.
 * @param key - Checklist identifier.
 * @returns The matching HelpChecklist or undefined if not found.
 */
export function getHelpChecklist(key: string): HelpChecklist | undefined {
  return HELP_CHECKLISTS.find(c => c.key === key);
}

/**
 * CONTEXTUAL_HELP - Maps admin routes to help topic ids for sidebar help.
 */
export const CONTEXTUAL_HELP: Record<string, string> = {
  '/admin': 'getting-started',
  '/admin/generate': 'generate',
  '/admin/omni': 'omni-seguimiento',
  '/admin/review': 'review',
  '/admin/brand': 'brand',
  '/admin/settings': 'settings',
  '/admin/image-configs': 'multimedia',
  '/admin/video-configs': 'multimedia',
  '/admin/audio-configs': 'multimedia',
  '/admin/prompts': 'prompts',
  '/admin/community': 'accounts',
  '/admin/accounts': 'accounts',
  '/admin/deploy': 'deploy',
  '/admin/publications': 'publish',
  '/admin/analytics': 'analytics',
  '/admin/integrations/looker-studio': 'looker-studio',
  '/admin/integrations/hubspot': 'crm-connectors',
  '/admin/integrations/salesforce': 'crm-connectors',
  '/admin/integrations/slack': 'crm-connectors',
  '/admin/integrations/automation': 'automation-webhooks',
  '/admin/settings/media': 'media-settings',
  '/admin/wizard/search-verification': 'search-verification',
  '/admin/search-verification': 'search-verification',
  '/admin/assets': 'assets',
  '/admin/backups': 'backups',
  '/admin/users': 'usuarios',
  '/admin/agents': 'prompts',
  '/admin/ads': 'ads',
  '/admin/onboarding/ads': 'ads',
  '/admin/ad-accounts': 'ads',
  '/admin/wizards': 'wizards',
  '/admin/activation': 'wizards',
  '/admin/wizard/plagiarism': 'plagiarism',
  '/admin/wizard/research': 'research-citations',
  '/admin/wizard/seo': 'seo-assistant',
  '/admin/wizard/email-channel': 'email-channel',
  '/admin/wizard/wordpress': 'wordpress-connector',
  '/admin/wizard/grammar': 'grammar',
  '/admin/wizard/templates': 'content-templates',
  '/admin/settings/updates': 'updates',
  '/admin/server-settings': 'server-settings',
  '/admin/settings/content-providers': 'plagiarism',
  '/admin/settings/content-providers/plagiarism': 'plagiarism',
  '/admin/settings/content-providers/research': 'research-citations',
  '/admin/plagiarism': 'plagiarism',
  '/admin/research': 'research-citations',
  '/admin/email-configs': 'email-channel',
  '/admin/wordpress-sites': 'wordpress-connector',
  '/admin/content-templates': 'content-templates',
  '/admin/content-templates/new': 'content-templates',
  '/admin/grammar-config': 'grammar',
  '/admin/brand-voice': 'brand-voice',
  '/admin/brand-voice/new': 'brand-voice',
  '/admin/seo-assistant': 'seo-assistant',
  '/admin/seo-settings': 'seo-assistant',
  '/admin/ab-tests': 'engagement-predictor',
  '/admin/review/:id': 'collision-locks',
  '/admin/social/inbox': 'collision-locks',
  '/admin/inbox/:id': 'collision-locks',
  '/admin/repurpose': 'repurposing',
  '/admin/marketing/case-studies': 'case-studies',
  '/admin/help': 'product-tour',
  '/admin/telegram': 'telegram',
  '/admin/telegram/connect': 'telegram',
  '/admin/reddit': 'reddit',
  '/admin/reddit/callback': 'reddit',
  '/admin/twitch': 'twitch',
  '/admin/twitch/callback': 'twitch',
  '/admin/tutorials': 'tutorials',
  '/admin/tutorials/new': 'tutorials',
  '/admin/help/guides/CAPACITOR.md': 'capacitor',
  '/admin/modules': 'modules',
  '/admin/agentic': 'goals',
  '/admin/agentic/new': 'goals',
  '/admin/agentic/approvals': 'agentic-approvals',
  '/admin/agentic/triggers': 'agentic-runtime',
  '/admin/tenants': 'tenants',
  '/admin/tenants/new': 'tenants',
  '/admin/gdpr': 'cumplimiento',
  '/admin/gdpr/retention': 'cumplimiento',
  '/admin/gdpr/exports': 'cumplimiento',
  '/admin/compliance': 'cumplimiento',
  '/admin/app-settings': 'sistema',
};

/**
 * CONFIG_HUB_HELP - Maps each config hub category (the 14 cards of the
 * "Panel de control", see configHubSections in views.ts) to its help topic
 * id. Use it to link a config section to its help article:
 *   `/admin/help?topic=${CONFIG_HUB_HELP[sectionId]}`
 * Every value must resolve with getHelpTopic() (enforced by src/help.test.ts).
 */
export const CONFIG_HUB_HELP: Record<string, string> = {
  ia: 'llm-config',
  marca: 'brand',
  email: 'email-providers',
  multimedia: 'multimedia',
  publicacion: 'publish',
  sitios: 'deploy',
  usuarios: 'usuarios',
  asistentes: 'wizards',
  backups: 'backups',
  modulos: 'modules',
  seguridad: 'security',
  sistema: 'sistema',
  analitica: 'analytics',
  cumplimiento: 'cumplimiento',
};
