/**
 * modules.ts - Module registry and presets for the on/off feature system.
 *
 * Purpose:
 *   Give non-technical users a friendly, grouped catalog of everything the
 *   panel can do, with human descriptions (no jargon) and one-click presets
 *   by company size. A client may hold a Total license and still run only the
 *   basics: presets are a starting point, never a floor, and every toggleable
 *   module can be switched off locally regardless of plan.
 *
 * Resolution order (see license.ts hasFeature):
 *   1. License (hard gate): premium features need the token entry.
 *   2. Local override (feature_overrides table): enabled=0 turns a module OFF.
 *   The core modules below are not toggleable at all.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { FEATURES, FEATURES_PREMIUM, type FeatureName } from './features';
import { setFeatureOverride, deleteFeatureOverride } from './db';

const PREMIUM_SET: ReadonlySet<string> = new Set(FEATURES_PREMIUM);

/**
 * Modulos con default OFF real (misma semantica que agentic_runtime): sin un
 * override explicito `enabled = 1` quedan apagados aunque la licencia los
 * permita, y ningun preset los prende (el preset Total los "restaura" borrando
 * el override, lo que aqui los deja apagados). Activarlos exige el toggle
 * individual en Módulos o `setFeatureOverride(feature, true)`.
 */
export const DEFAULT_OFF_FEATURES: ReadonlySet<string> = new Set([
  'agentic_runtime',
  'agentic_trigger_webhook',
  'agentic_trigger_schedule',
  'agentic_trigger_inbox',
  'agentic_trigger_rss',
  'youtube_synthetic_media',
  'linkedin_video_attribution',
  'tiktok_draft_inbox',
  'telegram_hitl_approval',
  'instagram_alt_text',
  'instagram_resumable_video',
  'instagram_login',
  'instagram_carousel',
  'mastodon_scheduled_statuses',
  'pinterest_trends_api',
  'pinterest_catalogs',
  'twitch_clip_factory',
  'threads_crosspost_instagram',
  'threads_polls',
  'threads_carousels',
  'twitter_paid_label',
  'twitter_tweet_editing',
  'twitter_owned_reads',
  'reddit_devvit_runtime',
  'tiktok_shop',
  'twitter_articles',
  'linkedin_newsletters',
  'home_agentico',
  'inbound_notify',
  'lead_notify',
  'content_studio',
  'rag_hybrid',
  'graphrag',
  'evals',
  'tot_planner',
  'reflexion',
  'observabilidad',
  'tool_intent_guard',
  'lora_adapters',
  'slm_precompress',
]);

/**
 * Modules that always run and have no toggle: authentication, brand, the AI
 * composer with one LLM, the publishing calendar, the knowledge base, the
 * site blog, panel docs/help and license management.
 */
export const CORE_MODULES: ReadonlyArray<{ id: string; label: string; description: string }> = [
  { id: 'auth', label: 'Usuarios y accesos', description: 'Quién entra al panel y qué puede hacer cada uno.' },
  { id: 'brand', label: 'Marca', description: 'Nombre, logo, colores y voz de tu empresa.' },
  { id: 'knowledge', label: 'Base de conocimiento', description: 'La fuente de verdad de tu negocio: web, PDFs y preguntas frecuentes.' },
  { id: 'composer', label: 'Creador de contenido con IA', description: 'Generá textos e imágenes con un asistente entrenado con tu información.' },
  { id: 'calendar', label: 'Calendario y publicación', description: 'Programá y publicá en tus redes desde un solo lugar.' },
  { id: 'blog', label: 'Blog del sitio', description: 'Artículos que el sistema publica en tu página web.' },
  { id: 'docs', label: 'Ayuda y documentación', description: 'Guías paso a paso y asistente de ayuda dentro del panel.' },
  { id: 'license', label: 'Licencia y estado', description: 'Estado de tu plan y datos de la instancia.' },
];

export interface ModuleInfo {
  feature: FeatureName;
  label: string;
  description: string;
  premium: boolean;
}

export interface ModuleGroup {
  id: string;
  label: string;
  description: string;
  modules: ModuleInfo[];
}

/**
 * Every toggleable feature, grouped for the UI. Descriptions are written for
 * non-technical users: what it does for them, not what it is.
 */
export const MODULE_GROUPS: ModuleGroup[] = [
  {
    id: 'redes',
    label: 'Redes sociales adicionales',
    description: 'Activá las redes extra donde querés publicar. La primera red siempre está incluida.',
    modules: [
      { feature: 'telegram', label: 'Telegram', description: 'Publicá en canales y grupos de Telegram.', premium: false },
      { feature: 'reddit', label: 'Reddit', description: 'Participá en comunidades de Reddit.', premium: false },
      { feature: 'twitch', label: 'Twitch', description: 'Anuncios y presencia en Twitch.', premium: false },
      { feature: 'linkedin_video_attribution', label: 'Videos con atribución en LinkedIn', description: 'Subí videos a LinkedIn con la atribución de origen (plantilla y enlace de referencia) incluida en el post. Viene apagado: activalo solo si publicás videos creados con IA en LinkedIn.', premium: false },
      { feature: 'tiktok_draft_inbox', label: 'Borrador a bandeja de TikTok', description: 'Cuando un borrador de TikTok no se puede publicar (falta video, app sin aprobar u otro error), dejalo por defecto en la bandeja de revisión para publicarlo a mano. Viene apagado: activalo solo si querés esa cola por defecto.', premium: false },
      { feature: 'telegram_hitl_approval', label: 'Aprobación HITL por botones en Telegram', description: 'Los borradores de Telegram no se publican directo: se envían al chat con botones inline Aprobar/Rechazar, y solo se publican cuando una persona aprueba desde Telegram (webhook /webhooks/telegram). Viene apagado: activalo solo si querés esa aprobación manual.', premium: false },
      { feature: 'instagram_alt_text', label: 'Alt text en Instagram', description: 'Agregá el texto alternativo del campo alt_text del borrador a las fotos publicadas en Instagram (accesibilidad). Viene apagado: activalo solo si cargás alt_text en los borradores.', premium: false },
      { feature: 'instagram_resumable_video', label: 'Video resumible en Instagram', description: 'Publicá videos como REELS en Instagram: por URL pública o subida resumible desde archivo local con la Resumable Upload API. Viene apagado: activalo solo si publicás videos en Instagram.', premium: false },
      { feature: 'instagram_login', label: 'Login de Instagram (Instagram API con Instagram Login)', description: 'Flujo alternativo de conexión que no pasa por Facebook Login: autorizá en instagram.com/oauth/authorize con los scopes instagram_business_* y cambiá el código por un token corto y uno de larga duración. Viene apagado: activalo solo si preferís este flujo al clásico con página de Facebook.', premium: false },
      { feature: 'instagram_carousel', label: 'Carrusel en Instagram', description: 'Publicá carruseles de 2 a 10 fotos o videos en Instagram con containers CAROUSEL: se crean los containers de cada item y un container padre que los agrupa. Viene apagado: activalo solo si publicás carruseles.', premium: false },
      { feature: 'mastodon_scheduled_statuses', label: 'Programación nativa en Mastodon', description: 'Programá toots en el servidor con scheduled_statuses (scheduled_at de la API); si la instancia no lo soporta o falla, el panel recae en su cola propia de publicaciones. Viene apagado: activalo solo si querés que Mastodon administre la agenda.', premium: false },
      { feature: 'pinterest_trends_api', label: 'Ideas de contenido con Trends API', description: 'Buscá keywords en tendencia en Pinterest con la Trends API v5 para inspirar borradores y pines. Viene apagado: activalo solo si usás Pinterest para planificar contenido.', premium: false },
      { feature: 'pinterest_catalogs', label: 'Catálogos de productos (Shopping) en Pinterest', description: 'Listá los feeds de catálogo de la cuenta de anuncios y consultá el estado de procesamiento de cada uno (última importación, errores y cantidad de items) para operar Pinterest Shopping. Viene apagado: activalo solo si sincronizás un catálogo de productos.', premium: false },
      { feature: 'twitch_clip_factory', label: 'Clip factory desde VOD con aprobación (HITL)', description: 'Creá propuestas de clips desde los VODs del canal de Twitch y mandalas a la bandeja de revisión: el clip solo se crea cuando una persona lo aprueba desde el panel. Viene apagado: activalo solo si querés esa aprobación manual.', premium: false },
      { feature: 'threads_crosspost_instagram', label: 'Cross-post a Instagram desde Threads', description: 'Al publicar un hilo en Threads, republicalo también en el feed de Instagram de la cuenta vinculada (is_feed_add). Viene apagado: activalo solo si querés duplicar el contenido en Instagram.', premium: false },
      { feature: 'threads_polls', label: 'Encuestas (polls) en Threads', description: 'Publicá hilos de texto con encuesta de 2 a 4 opciones con la Threads API. Viene apagado: activalo solo si usás encuestas.', premium: false },
      { feature: 'threads_carousels', label: 'Carruseles en Threads', description: 'Publicá carruseles de 2 a 10 imágenes en Threads con containers CAROUSEL. Viene apagado: activalo solo si publicás carruseles.', premium: false },
      { feature: 'twitter_paid_label', label: 'Etiqueta de contenido pagado en X', description: 'Detectá si un tuit fue promovido (paid) leyendo sus promoted_metrics al consultar métricas. Viene apagado: activalo solo si invertís en ads de X.', premium: false },
      { feature: 'twitter_tweet_editing', label: 'Edición de tuits (menos de 1 h)', description: 'Editá el texto de un tuit dentro de la primera hora desde su publicación. Viene apagado: activalo solo si tu plan de X habilita la edición de tuits.', premium: false },
      { feature: 'twitter_owned_reads', label: 'Lecturas propias (Owned Reads) en X', description: 'Obtené un resumen de impresiones (lecturas) de tus tuits recientes con non_public_metrics. Viene apagado: activalo solo si querés ese resumen.', premium: false },
      { feature: 'reddit_devvit_runtime', label: 'Runtime Devvit para Reddit', description: 'Modalidad opt-in del conector de Reddit para apps Devvit: validá triggers, jobs programados (cron), webhooks entrantes con firma HMAC y allowlist, y posts interactivos (Blocks). La app clásica OAuth sigue siendo el default. Viene apagado: activalo solo si desarrollás una app Devvit.', premium: false },
      { feature: 'tiktok_shop', label: 'TikTok Shop (Partner API)', description: 'Scaffold de la Partner API de TikTok Shop: lectura de productos, pedidos y fulfillment con firma V2, y cambios de estado de pedido con aprobación humana (HITL) en la bandeja. Requiere ser Partner/seller aprobado por TikTok. Viene apagado: activalo solo si vendés en TikTok Shop.', premium: false },
      { feature: 'twitter_articles', label: 'Artículos largos (longform) y posts de comunidad en X', description: 'Creá drafts de Articles (longform) en X y publicalos con aprobación humana (HITL), y publicá tuits dentro de comunidades (community_id / share_with_followers). Requiere X Premium (Articles) y membership de la comunidad. Viene apagado: activalo solo si publicás longform o en comunidades.', premium: false },
      { feature: 'linkedin_newsletters', label: 'Newsletters (artículos) de LinkedIn', description: 'Encolá una edición de newsletter como post ARTICLE con aprobación humana (HITL) en la bandeja: el request nunca publica solo, alguien aprueba y recién ahí se publica. Viene apagado: activalo solo si publicás newsletters desde el panel.', premium: false },
    ],
  },
  {
    id: 'ia',
    label: 'Inteligencia artificial',
    description: 'Herramientas de IA más allá del creador de contenido base.',
    modules: [
      { feature: 'video_generation', label: 'Videos con IA', description: 'Generá videos promocionales con inteligencia artificial.', premium: true },
      { feature: 'ai_image_editor', label: 'Editor de imágenes con IA', description: 'Retocá y adaptá imágenes con instrucciones en lenguaje simple.', premium: true },
      { feature: 'ai_research', label: 'Investigación con IA', description: 'Investigá temas, competencia y tendencias con fuentes.', premium: false },
      { feature: 'agent_workflows', label: 'Agentes y flujos automáticos', description: 'Cadena de pasos que la IA ejecuta sola (revisar, generar, publicar).', premium: false },
      { feature: 'agentic_runtime', label: 'Modo agentes autónomos', description: 'Los agentes ejecutan cadenas de pasos de IA solas (investigar, redactar, decidir), con un tope de presupuesto: al agotarse la tarea se pausa y te avisa, nunca publica a medias. Elegí cuán autónomo es con los perfiles Conservador, Equilibrado o Máxima. Viene apagado: activalo solo si querés automatización real.', premium: true },
      { feature: 'agentic_trigger_webhook', label: 'Agentes disparados por webhooks', description: 'Que un aviso de otro sistema (un formulario, una venta, un pago) ponga a correr un agente automáticamente. Requiere el modo agentes autónomos. Viene apagado: activalo solo si querés automatización real.', premium: true },
      { feature: 'agentic_trigger_schedule', label: 'Agentes disparados por horario', description: 'Que un agente corra solo a horas o días fijos: cada mañana, los lunes, el primero de mes. Requiere el modo agentes autónomos. Viene apagado: activalo solo si querés automatización real.', premium: true },
      { feature: 'agentic_trigger_inbox', label: 'Agentes disparados por la bandeja', description: 'Que un mensaje nuevo de la bandeja de redes ponga a correr un agente, por ejemplo cuando menciona una palabra clave. Requiere el modo agentes autónomos. Viene apagado: activalo solo si querés automatización real.', premium: true },
      { feature: 'agentic_trigger_rss', label: 'Agentes disparados por noticias', description: 'Que las novedades de una fuente de noticias que seguís pongan a correr un agente. Requiere el modo agentes autónomos. Viene apagado: activalo solo si querés automatización real.', premium: true },
      { feature: 'youtube_synthetic_media', label: 'Etiqueta de contenido sintético en YouTube', description: 'Marcá como contenido generado por IA los videos que subas a YouTube. YouTube exige esta etiqueta para material sintético; el panel la envía automáticamente cuando el módulo está activo. Viene apagado: activalo solo si publicás videos creados con IA.', premium: false },
      { feature: 'home_agentico', label: 'Home agéntico', description: 'Un asistente en la pantalla principal que responde preguntas sobre tu negocio y prepara borradores: lee tus métricas, la bandeja y el calendario según los módulos que tengas activos, y antes de crear cualquier cosa te pide aprobación. Viene apagado: activalo solo si querés trabajar desde el asistente.', premium: false },
      { feature: 'content_studio', label: 'Content Studio (equipo de contenido)', description: 'Un equipo de especialistas de IA para tus redes: guiones, respuestas a comentarios, calendario mensual, ideas, análisis y más, cada uno con su propio criterio y tu voz de marca. Los resultados quedan como borradores para que los revises antes de publicar. Viene apagado: activalo solo si querés este flujo de creación.', premium: false },
      { feature: 'rag_hybrid', label: 'Búsqueda híbrida del contexto', description: 'Mejora la forma en que la IA encuentra información de tu sitio web al generar contenido: combina la búsqueda por significado con la búsqueda clásica por palabras exactas y un re-ordenamiento final hecho por IA. Viene apagado: activalo solo si querés probar esta mejora.', premium: false },
      { feature: 'graphrag', label: 'Grafo de conocimiento', description: 'Convertí el conocimiento de marca en un grafo de entidades y relaciones: la IA extrae triples (sujeto, predicado, objeto) de textos y podés explorarlos con búsqueda por saltos (de 1 a 3). Los datos quedan aislados por tenant. Viene apagado: activalo solo si querés probar esta forma de navegar el conocimiento.', premium: false },
      { feature: 'evals', label: 'Evaluaciones de IA', description: 'Medí la calidad de los textos que genera la IA: cargá casos de prueba (un pedido típico y lo que esperás de la respuesta), ejecutá la evaluación y mirá el puntaje y el veredicto de cada caso. Un caso aprueba solo si sale bien en todas las corridas. Viene apagado: activalo solo si querés controlar la calidad de la generación.', premium: false },
      { feature: 'tot_planner', label: 'Planificación con alternativas (árbol de planes)', description: 'Cuando un agente autónomo arma un plan, primero genera varias alternativas, las compara con una regla fija de costo y riesgo, descarta las débiles y profundiza solo en la mejor. Si algo falla, vuelve al planificador de siempre. Viene apagado: activalo solo si querés probar esta forma de planificar.', premium: false },
      { feature: 'reflexion', label: 'Aprendizaje del revisor (reflexión)', description: 'El revisor de contenido recuerda en qué se equivocó antes: cuando una pieza necesita correcciones, guarda una lección breve y la tiene en cuenta al revisar la próxima. Solo aprende de correcciones reales, nunca cambia una pieza aprobada. Viene apagado: activalo solo si querés que el revisor mejore con el uso.', premium: false },
      { feature: 'observabilidad', label: 'Observabilidad (trazas de IA)', description: 'Registrá cada llamada al modelo, cada herramienta que usa un agente y cada corrida, con costo y latencia: una pantalla te muestra las trazas recientes, el gasto por cliente y los tiempos. Solo lectura, sin cambiar cómo funciona nada. Viene apagado: activalo solo si querés medir qué hace la IA.', premium: false },
      { feature: 'tool_intent_guard', label: 'Permisos de herramientas por intención', description: 'Un agente solo puede usar las herramientas que necesita para lo que está haciendo: si está generando contenido no puede tocar las de publicar, y ninguna de las de gestión de la plataforma. Los intentos quedan registrados. Viene apagado: activalo solo si querés esta protección extra.', premium: false },
      { feature: 'lora_adapters', label: 'Ajuste fino de marca (adapters)', description: 'Prepará un modelo afinado al tono de tu marca: el panel arma el conjunto de entrenamiento desde tus aprobaciones y rechazos, te da el script para entrenar en una GPU (gratis en Google Colab) y registra el resultado para usarlo con Ollama. Viene apagado: activalo solo si querés entrenar un modelo propio.', premium: false },
      { feature: 'slm_precompress', label: 'Pre-compresión con IA local (ahorro de tokens)', description: 'Antes de llamar a la IA de pago, un modelo chico de tu servidor local (Ollama) resume el contexto de tu sitio en pocas líneas: la IA principal recibe solo el resumen y gastás muchos menos tokens. Si Ollama está apagado o falla, se usa el contexto completo como siempre, sin errores. Viene apagado: activalo solo si tenés Ollama configurado.', premium: false },
    ],
  },
  {
    id: 'contenido',
    label: 'Contenido',
    description: 'Formas de crear, reutilizar y organizar publicaciones.',
    modules: [
      { feature: 'campaigns', label: 'Campañas', description: 'Agrupá publicaciones por objetivo o fecha especial.', premium: false },
      { feature: 'rss_feeds', label: 'Fuentes RSS', description: 'Convertí noticias de sitios que seguís en borradores automáticos.', premium: false },
      { feature: 'bulk_scheduling', label: 'Carga masiva', description: 'Programá muchas publicaciones de una con una planilla.', premium: false },
      { feature: 'ab_testing', label: 'Tests A/B', description: 'Probá dos versiones y quedate con la que funciona mejor.', premium: false },
      { feature: 'utm_builder', label: 'Enlaces con seguimiento (UTM)', description: 'Creá links que te dicen de dónde viene cada visita.', premium: false },
      { feature: 'link_in_bio', label: 'Link in Bio', description: 'Una página con todos tus links para la bio de Instagram.', premium: false },
      { feature: 'coediting', label: 'Edición en equipo', description: 'Varias personas escribiendo y aprobando el mismo contenido.', premium: false },
      { feature: 'tutorials', label: 'Tutoriales guiados', description: 'Recorridos paso a paso dentro del panel para tu equipo.', premium: false },
    ],
  },
  {
    id: 'engagement',
    label: 'Interacción con la audiencia',
    description: 'Escuchá, respondé y medí cómo reacciona tu público.',
    modules: [
      { feature: 'social_inbox', label: 'Bandeja de mensajes', description: 'Todos los comentarios y mensajes de tus redes en un solo lugar.', premium: false },
      { feature: 'inbound_notify', label: 'Aviso de mensajes entrantes', description: 'Cuando llega un comentario, mención, mensaje privado o reseña nuevo a la bandeja, avisá primero por el chat integrado de tu sitio (SgChat) si está conectado; si no, mandá el contenido por email a los responsables del área (o a la dirección de notificaciones si el área no tiene responsables). Viene apagado: activalo solo si querés avisos inmediatos de la bandeja.', premium: false },
      { feature: 'lead_notify', label: 'Aviso de leads entrantes', description: 'Cuando se captura un lead desde el formulario web (captura pública de leads), avisá primero por el chat integrado de tu sitio (SgChat) si está conectado; si no, mandá el contenido por email a los responsables del área (o a la dirección de notificaciones si no hay). Viene apagado: activalo solo si querés enterarte al instante de los leads que entran.', premium: false },
      { feature: 'social_listening', label: 'Escucha social', description: 'Monitoreá menciones de tu marca en las redes.', premium: false },
      { feature: 'competitor_benchmark', label: 'Análisis de competencia', description: 'Compará tus redes con las de tus competidores.', premium: false },
      { feature: 'employee_advocacy', label: 'Advocacy de empleados', description: 'Tu equipo comparte el contenido de la empresa en sus perfiles.', premium: true },
      { feature: 'influencer_crm', label: 'Gestión de influencers', description: 'Organizá colaboraciones con creadores e influencers.', premium: true },
    ],
  },
  {
    id: 'integraciones',
    label: 'Integraciones',
    description: 'Conexiones con otros sistemas y herramientas externas.',
    modules: [
      { feature: 'webhooks', label: 'Webhooks y automatizaciones', description: 'Avisá a otros sistemas cuando pasa algo (nuevo post, lead, etc.).', premium: false },
      { feature: 'sgchat_integration', label: 'SgChat (MCP)', description: 'Conectá el chat de tu sitio con el panel.', premium: true },
      { feature: 'email_campaigns', label: 'Campañas de email', description: 'Envíos de email masivos a tus contactos.', premium: false },
      { feature: 'looker_studio', label: 'Looker Studio', description: 'Mandá tus métricas a dashboards de Google Looker Studio.', premium: false },
      { feature: 'api_access', label: 'Acceso API', description: 'Permití que otros sistemas integren con el panel por API.', premium: true },
    ],
  },
  {
    id: 'analitica',
    label: 'Analítica y reportes',
    description: 'Números para saber qué funciona y justificar la inversión.',
    modules: [
      { feature: 'reports', label: 'Reportes', description: 'Informes periódicos de resultados de tus redes.', premium: false },
      { feature: 'advanced_analytics', label: 'Analítica avanzada', description: 'Métricas profundas, comparativas y evolución en el tiempo.', premium: false },
      { feature: 'paid_reports', label: 'Reportes pagos para clientes', description: 'Reportes profesionales para entregar a tus clientes.', premium: true },
      { feature: 'ads', label: 'Gestión de publicidad', description: 'Creá y controlá campañas pagas en redes.', premium: true },
    ],
  },
  {
    id: 'comercial',
    label: 'Comercial y marca blanca',
    description: 'Opciones para agencias y reventa.',
    modules: [
      { feature: 'white_label', label: 'Marca blanca', description: 'El panel con la marca de tu empresa, para revender.', premium: true },
    ],
  },
];

/** Flat lookup: feature -> module info. */
export const MODULES_BY_FEATURE: ReadonlyMap<string, ModuleInfo> = new Map(
  MODULE_GROUPS.flatMap((g) => g.modules.map((m) => [m.feature, m] as const))
);

/** Every toggleable feature name. */
export const TOGGLEABLE_FEATURES: FeatureName[] = FEATURES.filter(
  (f) => MODULES_BY_FEATURE.has(f)
) as FeatureName[];

export interface Preset {
  id: string;
  label: string;
  forWho: string;
  description: string;
  /** Modules turned ON by this preset (besides the untoggleable core). */
  enabled: FeatureName[];
}

/**
 * One-click starting points. Applying a preset only switches modules; the
 * user can then fine-tune any toggle individually. A Total license combined
 * with the "Esencial" preset is a fully supported scenario.
 */
export const PRESETS: Preset[] = [
  {
    id: 'esencial',
    label: 'Esencial',
    forWho: 'PyME o prueba',
    description: 'Solo lo necesario: crear con IA, programar y publicar. Todo lo demás queda apagado.',
    enabled: [],
  },
  {
    id: 'estandar',
    label: 'Estándar',
    forWho: 'Equipo de marketing',
    description: 'Lo esencial más bandeja de mensajes, fuentes de noticias, reportes y enlaces con seguimiento.',
    enabled: ['social_inbox', 'rss_feeds', 'reports', 'utm_builder', 'telegram', 'reddit', 'twitch'],
  },
  {
    id: 'avanzado',
    label: 'Avanzado',
    forWho: 'Agencia',
    description: 'Para manejar varios clientes: suma campañas, tests A/B, carga masiva, escucha social y automatizaciones.',
    enabled: [
      'social_inbox', 'rss_feeds', 'reports', 'utm_builder', 'telegram', 'reddit', 'twitch',
      'campaigns', 'ab_testing', 'bulk_scheduling', 'social_listening', 'agent_workflows', 'webhooks',
    ],
  },
  {
    id: 'total',
    label: 'Total',
    forWho: 'Enterprise',
    description: 'Todas las funciones que tu licencia permita, activadas.',
    enabled: [...TOGGLEABLE_FEATURES],
  },
];

/**
 * @summary Apply a preset: modules in its list go back to default (ON for
 * base features when the license allows, premium per token) and every other
 * toggleable module gets an explicit local OFF override.
 * @param presetId - One of PRESETS ids.
 * @returns The applied preset, or undefined if the id is unknown.
 */
export function applyPreset(presetId: string): Preset | undefined {
  const preset = PRESETS.find((p) => p.id === presetId);
  if (!preset) {
    return undefined;
  }
  const on = new Set<string>(preset.enabled);
  for (const feature of TOGGLEABLE_FEATURES) {
    if (on.has(feature)) {
      deleteFeatureOverride(feature);
    } else {
      setFeatureOverride(feature, false);
    }
  }
  return preset;
}
