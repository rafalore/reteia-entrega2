/**
 * Embedded setup tutorials for wizards that connect to external services.
 * CW-126: every wizard step that asks for credentials or external service
 * configuration ships an embedded, step-by-step tutorial so an operator can
 * complete the setup without leaving the panel. CW-127 extends the same
 * pattern to the internal feature wizards (brand, templates, modules,
 * prompts, manual AI writers) with usage guides instead of credential guides.
 *
 * This module reuses the renderer and types from credential-tutorials.ts so
 * both families render identically and share one stylesheet. The split exists
 * because these tutorials describe whole services (Slack, WordPress, SMTP…)
 * rather than ad-platform credential pairs.
 */
import { credentialTutorialCss, renderTutorialPanel, type CredentialTutorial } from './credential-tutorials';

export { credentialTutorialCss };

const SLACK_TUTORIAL: CredentialTutorial = {
  id: 'slack',
  platform: 'Slack',
  summary: 'Slack recibe notificaciones del panel (nuevos contactos, cotizaciones, alertas) en un canal elegido mediante un webhook entrante.',
  officialUrl: 'https://api.slack.com/messaging/webhooks',
  officialLabel: 'Guía de incoming webhooks de Slack',
  envVars: ['SLACK_WEBHOOK_URL'],
  docPath: 'docs/guides/SLACK_NOTIFICATIONS.md',
  steps: [
    {
      title: 'PASO 1 — Entrá a Slack API y creá una app',
      detail: 'Abrí https://api.slack.com/apps con tu cuenta del workspace. Hacé clic en «Create New App» → «From scratch». En «App Name» escribí un nombre (por ejemplo mimarca) y en «Pick a workspace» elegí el workspace donde querés recibir las notificaciones. Terminá tocando «Create App».',
    },
    {
      title: 'PASO 2 — Activá los Incoming Webhooks',
      detail: 'En el menú lateral izquierdo de tu app, entrá a «Features» → «Incoming Webhooks». Arriba de todo está el switch «Activate Incoming Webhooks»: ponelos en On.',
    },
    {
      title: 'PASO 3 — Agregá el webhook a un canal',
      detail: 'En la misma pantalla, más abajo, tocá el botón «Add New Webhook to Workspace». Slack te pide elegir el destino: en «Search for a channel» escribí el nombre del canal que recibirá las notificaciones y tocá «Allow» para autorizar.',
    },
    {
      title: 'PASO 4 — Copiá la URL del webhook',
      detail: 'La tabla «Webhook URLs for Your Workspace» ahora tiene una fila con tu canal. En su columna «Webhook URL» está la dirección https://hooks.slack.com/services/T…/B…/…. Tocala y usá el botón «Copy» para copiarla completa.',
    },
    {
      title: 'PASO 5 — Pegá la URL en el panel',
      detail: 'Volvé al asistente del panel y pegá la URL completa en el campo «Webhook de Slack» de abajo (Ctrl+V). Guardá: el asistente valida que la URL tenga el formato correcto de hooks.slack.com.',
      pasteTo: 'Webhook de Slack',
    },
  ],
  pitfalls: [
    'La URL del webhook es secreta: cualquiera que la tenga puede publicar en tu canal. No la subas a repositorios públicos ni la mandes por mail.',
    'Si la URL deja de funcionar (nada llega al canal), alguien la revocó desde la app de Slack: volvé al PASO 3 y generá una nueva.',
    'El mensaje de prueba puede tardar unos segundos en llegar; si no llega, verificá que el canal siga existiendo y que la app no haya sido desinstalada del workspace.',
  ],
};

const WORDPRESS_TUTORIAL: CredentialTutorial = {
  id: 'wordpress',
  platform: 'WordPress',
  summary: 'Este conector publica en tu sitio WordPress por REST API usando Application Passwords: no requiere plugins ni expone tu contraseña de acceso.',
  officialUrl: 'https://developer.wordpress.org/rest-api/',
  officialLabel: 'Documentación REST API de WordPress',
  // El conector guarda sus credenciales en la base del panel (no en el .env).
  envVars: [],
  docPath: 'docs/guides/WORDPRESS_CONNECTOR.md',
  steps: [
    {
      title: 'PASO 1 — Entrá al escritorio de WordPress',
      detail: 'Iniciá sesión en el wp-admin de tu sitio (la dirección suele ser https://tusitio.com/wp-admin) con un usuario que tenga rol Editor o Administrador: las entradas se publican con ese usuario.',
    },
    {
      title: 'PASO 2 — Abrí tu perfil de usuario',
      detail: 'En el menú lateral izquierdo tocá «Usuarios» → «Tu perfil». Si el escritorio está en inglés: «Users» → «Your Profile».',
    },
    {
      title: 'PASO 3 — Generá la contraseña de aplicación',
      detail: 'Bajá hasta la sección «Contraseñas de aplicación» («Application Passwords»). En el campo de nombre escribí algo que identifique el panel (por ejemplo panel) y tocá el botón «Agregar nueva contraseña de aplicación» («Add New Application Password»). Aparece la contraseña en 4 grupos de caracteres separados por espacios: copiala de inmediato, porque se muestra UNA SOLA VEZ y después no se puede volver a ver.',
    },
    {
      title: 'PASO 4 — Completá los tres campos del panel',
      detail: 'Volvé al asistente del panel: en «URL del sitio» pegá la dirección base del sitio (por ejemplo https://tusitio.com, sin /wp-admin), en «Usuario de WordPress» el nombre exacto del usuario del PASO 1 y en «Application Password» la contraseña del PASO 3 (podés pegarla con los espacios, el panel los limpia).',
      pasteTo: 'Application Password',
    },
    {
      title: 'PASO 5 — (Opcional) Categoría y tags, y guardá',
      detail: 'Si querés, completá «ID de categoría default» y «Tags default» con números (el ID de una categoría se ve en la URL del escritorio al editarla: tag_ID=12). Guardá para terminar: la primera publicación confirmará que la conexión funciona.',
    },
  ],
  pitfalls: [
    'La contraseña de aplicación solo se muestra completa al crearla: si la perdiste, volvé a «Tu perfil», eliminá la anterior de la lista y generá otra (el PASO 3).',
    'Si el sitio está detrás de Cloudflare o un firewall de aplicaciones, la REST API puede estar bloqueada y las publicaciones fallan con 403 aunque la contraseña sea correcta.',
    'El sitio debe usar HTTPS; sobre HTTP muchos hosts rechazan las credenciales.',
  ],
};

const WRITESONIC_TUTORIAL: CredentialTutorial = {
  id: 'writesonic',
  platform: 'Writesonic',
  summary: 'Writesonic genera artículos SEO largos. Necesitás una API key del API Dashboard de tu cuenta; el acceso a la API depende del plan (no es lo mismo que la suscripción web).',
  officialUrl: 'https://apidocs.writesonic.com/',
  officialLabel: 'Documentación de la API de Writesonic',
  // Las keys se guardan encriptadas en la base del panel (no en el .env).
  envVars: [],
  docPath: 'docs/guides/CONTENT_PROVIDERS.md',
  steps: [
    {
      title: 'PASO 1 — Iniciá sesión en Writesonic',
      detail: 'Entrá a app.writesonic.com e iniciá sesión con tu cuenta. Si todavía no tenés una, registrate primero en writesonic.com y verificá el email que te llega (sin verificación no podés entrar al dashboard).',
    },
    {
      title: 'PASO 2 — Abrí el API Dashboard',
      detail: 'Pasá el mouse sobre tu nombre/avatar (arriba a la derecha): en el menú que se despliega aparece «API Dashboard». Tocalo.',
    },
    {
      title: 'PASO 3 — Generá y copiá la API key',
      detail: 'En el API Dashboard tocá «Generate API Key» (o copiá la que ya tengas en la lista). Copiala completa apenas aparece, con el ícono de copiar.',
    },
    {
      title: 'PASO 4 — Pegá la key en el panel',
      detail: 'Volvé al asistente del panel y pegá la key en «API key de Writesonic» de abajo. El campo «Content Type» queda en paragraph-writer por defecto, que es el valor adecuado para artículos: no lo cambies salvo que sepas exactamente qué querés. Guardá para activar el conector.',
      pasteTo: 'API key de Writesonic',
    },
  ],
  pitfalls: [
    'El acceso a la API depende del plan: podés tener Writesonic web sin acceso a API. Si tu plan no lo incluye, el API Dashboard muestra un aviso para subir de plan y el endpoint responde 402 (pago requerido).',
    'Tratá la key como un secreto: cualquiera que la tenga puede usar tu saldo de Writesonic.',
  ],
};

const COPYAI_TUTORIAL: CredentialTutorial = {
  id: 'copyai',
  platform: 'Copy.ai',
  summary: 'Copy.ai ejecuta workflows de marketing vía API. Necesitás una API key de tu workspace (solo la ven los administradores) y el ID del workflow publicado que querés ejecutar.',
  officialUrl: 'https://docs.copy.ai/docs/getting-started',
  officialLabel: 'Getting started de la API de Copy.ai',
  // Las keys se guardan encriptadas en la base del panel (no en el .env).
  envVars: [],
  docPath: 'docs/guides/CONTENT_PROVIDERS.md',
  steps: [
    {
      title: 'PASO 1 — Iniciá sesión en Copy.ai con la cuenta administradora',
      detail: 'Entrá a app.copy.ai. OJO: usá la cuenta que es ADMINISTRADORA del workspace, porque la sección de API keys solo la ven los administradores.',
    },
    {
      title: 'PASO 2 — Abrí «Configuration» → «API Keys»',
      detail: 'En el menú lateral izquierdo tocá «Configuration» y entrá a la tarjeta «API Keys». Tocá el botón para crear una key nueva, ponle un nombre que la identifique (por ejemplo panel) y copiala completa apenas aparece.',
    },
    {
      title: 'PASO 3 — Pegá la key en el panel',
      detail: 'Volvé al asistente del panel y pegá la key en «API key de Copy.ai» de abajo, sin espacios al inicio ni al final.',
      pasteTo: 'API key de Copy.ai',
    },
    {
      title: 'PASO 4 — Conseguí el Workflow ID y pegalo',
      detail: 'El «Workflow ID» es del workflow PUBLICADO que querés ejecutar dentro de Copy.ai: abrí ese workflow, tocá la pestaña «API» y en la sección «Use as API» copiá el ID (empieza con WFCG-). Pegalo en «Workflow ID» del asistente y guardá para activar el conector.',
      pasteTo: 'Workflow ID',
    },
  ],
  pitfalls: [
    'La API de Copy.ai está disponible en planes de pago; en el plan gratuito el workflow no se puede publicar ni usar como API.',
    'El Workflow ID es del workflow publicado: si el workflow no está publicado en Copy.ai, las llamadas fallan aunque la key sea válida.',
    'Si «Configuration» → «API Keys» no te aparece, tu usuario no es administrador del workspace: entrá con la cuenta admin o pedile a quien la tenga.',
    'Si rotás la key, actualizá también cualquier otro sistema que la use: las keys anteriores dejan de funcionar en minutos.',
  ],
};

const RYTR_TUTORIAL: CredentialTutorial = {
  id: 'rytr',
  platform: 'Rytr',
  summary: 'Rytr genera textos cortos (slogans, descripciones, emails) con su API REST. El acceso a la API se habilita aparte desde la web y arranca gratis con 10.000 créditos.',
  officialUrl: 'https://rytr.me/products/api',
  officialLabel: 'Acceso a la API de Rytr',
  // Las keys se guardan encriptadas en la base del panel (no en el .env).
  envVars: [],
  docPath: 'docs/guides/CONTENT_PROVIDERS.md',
  steps: [
    {
      title: 'PASO 1 — Creá tu cuenta en Rytr',
      detail: 'Entrá a rytr.me y registrate con tu email: te llega un correo de confirmación que tenés que aceptar. La API usa las credenciales de esa misma cuenta.',
    },
    {
      title: 'PASO 2 — Pedí acceso a la API',
      detail: 'Abrí rytr.me/products/api y tocá el botón para empezar con la API (registro de desarrollador). El alta da 10.000 créditos de API gratis para probar. OJO: el habilitamiento puede no ser inmediato.',
    },
    {
      title: 'PASO 3 — Copiá tu API key',
      detail: 'Con el acceso habilitado, iniciá sesión en tu cuenta de Rytr (app.rytr.me) y entrá a la sección de API de tu cuenta: ahí figura tu API key. Copiala completa. Si esa sección no aparece, todavía no te habilitaron el acceso del PASO 2.',
    },
    {
      title: 'PASO 4 — Pegá la key en el panel',
      detail: 'Volvé al asistente del panel y pegá la key en «API key de Rytr» de abajo. Guardá para activar el conector.',
      pasteTo: 'API key de Rytr',
    },
  ],
  pitfalls: [
    'El acceso a la API no es inmediato: si la sección de API no aparece en tu cuenta, esperá la habilitación o escribile al soporte de Rytr.',
    'La API consume créditos por caracteres generados: los límites dependen del plan y los artículos muy largos pueden truncarse.',
    'No confundas la API key con el «API access token» del plugin de Rytr para otros CMS: son credenciales distintas.',
  ],
};

const SIMPLIFIED_TUTORIAL: CredentialTutorial = {
  id: 'simplified',
  platform: 'Simplified',
  summary: 'Simplified integra escritura IA con gráficos y calendario editorial. Su API (Bearer token) solo está incluida en los planes Growth y Enterprise: en los planes menores no existe la sección de keys.',
  officialUrl: 'https://simplified.readme.io/',
  officialLabel: 'Documentación de la API de Simplified',
  // Las keys se guardan encriptadas en la base del panel (no en el .env).
  envVars: [],
  docPath: 'docs/guides/CONTENT_PROVIDERS.md',
  steps: [
    {
      title: 'PASO 1 — Iniciá sesión y verificá tu plan',
      detail: 'Entrá a app.simplified.com con tu cuenta de workspace. La API solo viene incluida en los planes Growth y Enterprise: si estás en un plan menor, el paso 2 directamente no existe y hay que subir de plan desde la sección de planes/billing de tu cuenta en simplified.com.',
    },
    {
      title: 'PASO 2 — Abrí «Settings» → «API Keys»',
      detail: 'Con sesión iniciada, tocá tu avatar (arriba a la derecha) → «Settings» → «API Keys».',
    },
    {
      title: 'PASO 3 — Creá y copiá la API key',
      detail: 'Tocá «Create API Key» (o «Generate»), ponle un nombre que la identifique (por ejemplo panel) y copiala completa apenas aparece: es un Bearer token estándar que sirve con cualquier herramienta.',
    },
    {
      title: 'PASO 4 — Pegá la key y elegí la plantilla',
      detail: 'Pegá la key en «API key de Simplified» de abajo. En «Plantilla AI Writer» queda la plantilla por defecto, que ya sirve para artículos; si preferís otra (blog-generator o freestyle) elegila del desplegable. Guardá para activar el conector.',
      pasteTo: 'API key de Simplified',
    },
  ],
  pitfalls: [
    'Sin plan Growth o Enterprise no hay API: la sección «API Keys» no aparece en «Settings». No es un error del panel, es la regla de Simplified.',
    'Simplified tiene límites estrictos de requests por minuto; programá los usos masivos con pausas.',
    'Tratá la key como un secreto: cualquiera que la tenga consume tu cuota de Simplified.',
  ],
};

const BYOK_TUTORIAL: CredentialTutorial = {
  id: 'byok',
  platform: 'Proveedores LLM (BYOK)',
  summary: 'Traé tu propia clave de OpenAI, Anthropic, Google u OpenRouter para potenciar el asistente. La clave se guarda encriptada y solo sale del servidor cuando llama al modelo.',
  officialUrl: 'https://openrouter.ai/keys',
  officialLabel: 'Panel de claves de OpenRouter',
  // Las claves BYOK se guardan encriptadas en la base del panel (no en el .env).
  envVars: [],
  docPath: 'docs/guides/LLM_SETUP.md',
  steps: [
    {
      title: 'PASO 1 — Elegí el proveedor en el select',
      detail: 'Arriba de todo, en el campo «Proveedor», elegí dónde conseguir la clave: OpenRouter (cientos de modelos con una sola key), OpenAI, Anthropic, Google Gemini, Ollama (local, sin key) u Otro (cualquier endpoint compatible con OpenAI).',
    },
    {
      title: 'PASO 2 — Generá la clave en la consola del proveedor',
      detail: 'Abrí la consola que corresponda y creá una API key nueva: OpenRouter en openrouter.ai/keys, OpenAI en platform.openai.com/api-keys, Anthropic en console.anthropic.com/settings/keys, Gemini en aistudio.google.com/api-keys. Copiala completa apenas aparece: en OpenRouter y Google la key se muestra una sola vez.',
    },
    {
      title: 'PASO 3 — Completá los tres campos de credenciales',
      detail: 'Pegá la clave en «API key» (si elegiste Ollama, el campo pasa a ser opcional y lo dejás vacío). Verificá «Endpoint base» (lo trae precargado según el proveedor; termina en /v1 en los compatibles con OpenAI) y «Modelo» (por ejemplo gpt-4o-mini, claude-3-5-haiku-latest, google/gemini-2.0-flash-exp:free o llama3.1).',
      pasteTo: 'API key',
    },
    {
      title: 'PASO 4 — Activá y verificá',
      detail: 'Avanzá al último paso del asistente («Activar y verificar»). Si querés que el sistema use tu proveedor para las llamadas de IA, marcá «Usar mi proveedor para las llamadas de IA» y finalizá: el asistente verifica que la conexión funcione con tu clave.',
    },
  ],
  pitfalls: [
    'Facturación: cada llamada consume créditos de tu cuenta del proveedor. Configurá límites de gasto en la consola (OpenRouter permite tope por key).',
    'Las claves nunca se muestran de vuelta después de guardar; si la perdés, cargá una nueva en el mismo campo.',
    'Si el campo dice «API key (opcional)» y lo dejás vacío, se conserva la key que ya estaba guardada: no hace falta volver a pegarla al editar.',
    'Un 401 (no autorizado) casi siempre es la key mal copiada (con espacios de más o cortada): volvé a copiarla del todo y pegala de nuevo.',
  ],
};

const LLM_TUTORIAL: CredentialTutorial = {
  id: 'llm',
  platform: 'Configuración LLM del sistema',
  summary: 'El sistema completa textos y respuestas con un LLM. Podés usar Ollama local (sin costo, sin datos que salgan del servidor) o APIs gestionadas (OpenRouter, Groq).',
  officialUrl: 'https://ollama.com/download',
  officialLabel: 'Descarga de Ollama',
  envVars: ['OLLAMA_URL', 'OLLAMA_MODEL', 'OPENROUTER_API_KEY', 'OPENROUTER_MODEL'],
  docPath: 'docs/guides/LLM_SETUP.md',
  steps: [
    {
      title: 'PASO 1 — Elegí el proveedor',
      detail: 'En el campo «Proveedor» elegí el modo: «Ollama (local)» corre en tu servidor sin costo y sin que los datos salgan de la máquina; OpenAI, OpenRouter, Groq, Cerebras, DeepSeek y Qwen son APIs gestionadas que se pagan por uso; «Otro compatible con OpenAI» sirve para cualquier endpoint con el formato de OpenAI.',
    },
    {
      title: 'PASO 2 — Si elegiste Ollama: instalalo y levantalo',
      detail: 'Descargá Ollama desde ollama.com/download, ejecutá «ollama pull llama3.1» (o el modelo que vayas a usar) y dejá el servicio corriendo («ollama serve»). El endpoint por defecto es http://localhost:11434 y NO necesitás API key.',
    },
    {
      title: 'PASO 3 — Si elegiste una API gestionada: generá la key',
      detail: 'Creá la API key en la consola del proveedor: OpenAI en platform.openai.com/api-keys, OpenRouter en openrouter.ai/keys, Groq en console.groq.com/keys, Cerebras en cloud.cerebras.ai, DeepSeek en platform.deepseek.com/api_keys, Qwen en la consola de Alibaba Cloud Model Studio (modelstudio.console.alibabacloud.com: tocá tu avatar → «API-KEY»). Copiala completa apenas aparece.',
    },
    {
      title: 'PASO 4 — Completá los campos de este paso',
      detail: 'Pegá la key en «API key» (con Ollama dejalo vacío). «Endpoint base» y «Modelo» vienen precargados según el proveedor (por ejemplo openai/gpt-oss-120b en Groq o deepseek-chat en DeepSeek): cambialos solo si sabés qué querés.',
      pasteTo: 'API key',
    },
    {
      title: 'PASO 5 — Probá la conexión y cargá modelos',
      detail: 'Tocá «Probar conexión y cargar modelos» junto a los campos: el sistema hace una llamada real con tus datos y lista los modelos disponibles. Al avanzar al paso siguiente, el panel ya envió una petición de prueba; si falló, volvé y corregí la key, el endpoint o el modelo.',
    },
  ],
  pitfalls: [
    'Ollama solo es visible si corre en la misma máquina o red que el panel; desde un hosting remoto necesitás la URL pública del servidor Ollama o un túnel.',
    'Con APIs gestionadas cada llamada consume saldo: empezá con límites bajos en la consola del proveedor y revisá el uso la primera semana.',
    'Un error 401 casi siempre es la key mal copiada (espacios de más o cortada); un 404 suele ser el endpoint o el modelo mal escritos.',
  ],
};

const MCP_TUTORIAL: CredentialTutorial = {
  id: 'mcp',
  platform: 'Servidor MCP',
  summary: 'El servidor MCP expone herramientas del panel (ODoo, bases de datos, webhooks) para que agentes compatibles con MCP las invoquen de forma controlada.',
  officialUrl: 'https://modelcontextprotocol.io/',
  officialLabel: 'Especificación del Model Context Protocol',
  envVars: ['MCP_SERVER_ENABLED', 'MCP_API_KEY', 'MCP_ALLOWED_TOOLS'],
  docPath: 'docs/guides/mcp-sgchat.md',
  steps: [
    {
      title: 'PASO 1 — Habilitá el servidor',
      detail: 'En el paso anterior («Habilitar el servidor MCP») marcá el checkbox «Habilitar servidor MCP» y completá «URL del panel» con la URL pública de este panel (por ejemplo https://panel.tuempresa.com). El campo suele venir precargado con la URL de esta instalación: verificá que sea la pública con https (no una dirección de red interna), porque es la dirección que usarán los clientes MCP. Sin el checkbox activo, el endpoint /mcp no responde.',
    },
    {
      title: 'PASO 2 — Generá la API key',
      detail: 'Creá una clave larga y aleatoria de 32+ caracteres (podés empezarla con mcp_ para identificarla, como sugiere el campo) y pegala en «API key de MCP». Los clientes MCP la envían en cada llamada, así que guardala en un gestor de contraseñas.',
      pasteTo: 'API key de MCP',
    },
    {
      title: 'PASO 3 — Revisá las tools permitidas',
      detail: 'En «Tools permitidas» (una por línea) quedan precargadas tools de solo lectura: get_publication_status, get_recent_analytics, get_deploy_status y get_content_inventory. Agregá o quitá solo lo que el cliente necesite: cada línea es una función que el cliente MCP puede invocar.',
      pasteTo: 'Tools permitidas',
    },
    {
      title: 'PASO 4 — Guardá y probá el test de conexión',
      detail: 'Guardá el asistente. En el último paso («Test de conexión») el panel te muestra el endpoint {PANEL_URL}/mcp y un comando curl listo con el header Authorization: Bearer: ejecutalo desde una terminal para confirmar que responde.',
    },
  ],
  pitfalls: [
    'Tratá la API key como una contraseña root: con ella un cliente puede invocar las tools configuradas. No la compartas por canales inseguros.',
    'Agregá a «Tools permitidas» solo lo necesario: una tool que escribe (crear o modificar datos) da a ese cliente el poder de hacerlo sin pasar por el panel.',
    'Cambiar las tools o la URL del panel corta las sesiones activas de los clientes MCP: reconectalos después de guardar.',
  ],
};

const ODOO_MCP_TUTORIAL: CredentialTutorial = {
  id: 'odoo-mcp',
  platform: 'MCP de ODoo (autoalta)',
  summary: 'El alta de clientes en ODoo se hace por MCP: el sistema llama al tool «customer.provision» del MCP de ODoo con la URL y la key configuradas.',
  officialUrl: '',
  officialLabel: '',
  envVars: ['ODOO_MCP_URL', 'ODOO_MCP_API_KEY', 'ODOO_MCP_PROVISION_TOOL', 'ODOO_WEB_URL'],
  docPath: 'docs/onboarding-wizard.md',
  steps: [
    {
      title: 'PASO 1 — Pedí la URL y la API key del MCP de Odoo',
      detail: 'El MCP de Odoo lo administra quien gestiona el ERP: pedile la URL base del servidor MCP y la API key asociada a este panel. OJO: no son credenciales de login de Odoo, son la URL y la clave del servidor MCP que expone las herramientas. Se cargan en el .env del panel como ODOO_MCP_URL y ODOO_MCP_API_KEY.',
    },
    {
      title: 'PASO 2 — Confirmá el nombre del tool de alta',
      detail: 'Verificá con el administrador del MCP que el tool de alta se llama exactamente customer.provision (es el valor por defecto de ODOO_MCP_PROVISION_TOOL). Si en tu instalación tiene otro nombre, actualizá esa variable en el .env; un nombre distinto hace fallar el alta.',
    },
    {
      title: 'PASO 3 — (Opcional) Configurá la URL web de Odoo',
      detail: 'Si querés el enlace «Abrir Odoo» al finalizar, completá ODOO_WEB_URL con la dirección del ERP (por ejemplo https://erp.tuempresa.com). Sin esta variable el alta funciona igual, solo sin el acceso directo.',
    },
    {
      title: 'PASO 4 — Este paso corre solo',
      detail: 'No hay nada que pegar acá: al llegar a este paso, el panel ya llama al MCP de Odoo con los datos del cliente (nombre, slug y plan) y registra el alta. Si Odoo responde OK, ves el aviso «Listo»; si no, el paso queda pendiente y podés seguir el resto del alta y reintentarlo después las veces que haga falta sin duplicar el registro.',
    },
  ],
  pitfalls: [
    'Sin ODOO_MCP_URL y ODOO_MCP_API_KEY configuradas en el .env el alta automática no corre: el paso queda pendiente y el cliente se da de alta a mano en Odoo.',
    'La API key del MCP es distinta de cualquier usuario de Odoo: no uses credenciales de login del ERP.',
    'Si el MCP está detrás de VPN o IP allowlist, el servidor del panel debe tener salida a esa red, si no la llamada falla.',
    'Los reintentos usan una clave de idempotencia estable: apretar «Reintentar» varias veces no crea registros duplicados en Odoo.',
  ],
};

const AUTOMATION_WEBHOOKS_TUTORIAL: CredentialTutorial = {
  id: 'automation-webhooks',
  platform: 'Webhooks de salida',
  summary: 'Los webhooks de salida avisan a sistemas externos (Zapier, n8n, Make, tu ERP) cuando algo pasa en el panel: nuevo lead, cotización enviada, mensaje recibido.',
  officialUrl: 'https://hooks.zapier.com/',
  officialLabel: 'Webhooks entrantes de Zapier (ejemplo)',
  // Las URLs de los webhooks se guardan en la base del panel (no en el .env).
  envVars: [],
  docPath: 'docs/guides/AUTOMATION_WEBHOOKS.md',
  steps: [
    {
      title: 'PASO 1 — Creá el receptor en tu herramienta (ejemplo Zapier)',
      detail: 'En zapier.com tocá «Create» → «Webhooks by Zapier» → «Catch Hook» → «Continue»: Zapier te da una URL del tipo https://hooks.zapier.com/hooks/catch/… y espera el primer evento. Alternativas: en n8n usá el nodo «Webhook»; en Make, el módulo Webhooks → «Custom webhook». Cualquier endpoint HTTPS que acepte POST sirve.',
    },
    {
      title: 'PASO 2 — Pegá la URL en el panel',
      detail: 'Copiá la URL del receptor y pegala en «URL del webhook de destino» de abajo. Es la dirección a la que Reteia enviará los eventos que elijas.',
      pasteTo: 'URL del webhook de destino',
    },
    {
      title: 'PASO 3 — (Opcional) Agregá el secret compartido',
      detail: 'Si tu receptor valida firmas, escribí el mismo secreto en «Secret compartido (saliente)» y en tu herramienta: Reteia firma el cuerpo de cada evento con HMAC-SHA256. Se cifra antes de guardarse.',
      pasteTo: 'Secret compartido (saliente)',
    },
    {
      title: 'PASO 4 — Elegí los eventos a enviar',
      detail: 'En «Eventos a enviar» quedan precargados los 4 eventos que soporta el sistema, separados por coma: post.published, post.scheduled, post.failed, draft.approved. Son los únicos disponibles: si escribís otro nombre (ej. lead.created), no se dispara nada. Quitá los que no te interesen.',
      pasteTo: 'Eventos a enviar',
    },
    {
      title: 'PASO 5 — Guardá y probá',
      detail: 'Guardá la automatización y dispará un evento de prueba (desde la página «Automatizaciones» del panel, /admin/integrations/automation, si está disponible en tu versión, o publicando algo). En Zapier, la pantalla del Catch Hook muestra la petición recibida para mapear los campos. Si configurás también webhooks ENTRANTES, el paso «Endpoint público» te da la URL /api/webhooks/<proveedor> para pegar en el proveedor.',
    },
  ],
  pitfalls: [
    'Los endpoints que tardan más de 10 segundos o responden con error se reintentan con backoff; después de varios fallos seguidos la automatización se pausa sola y hay que reactivarla.',
    'Un mismo evento puede llegar más de una vez por los reintentos: tu receptor tiene que ser idempotente (ignorar duplicados por el id del evento).',
    'Los receptores públicos sin secret aceptan datos de cualquiera que adivine la URL: usá el secret compartido o un token en la URL.',
    'En la dirección entrante, si cargás «Secret de firma (entrante)», Reteia rechaza las peticiones que vengan sin firma o con firma inválida.',
  ],
};

const ADS_OAUTH_TUTORIAL: CredentialTutorial = {
  id: 'ads-oauth',
  platform: 'Conexión OAuth de plataformas de ads',
  summary: 'Cada plataforma de publicidad (Meta, Google, LinkedIn, X, TikTok, Pinterest) se conecta por OAuth: autorizás una vez y el panel renueva los tokens solo.',
  officialUrl: '',
  officialLabel: '',
  // Las cuentas conectadas por OAuth se guardan en la base del panel (los
  // client_id/secret de cada plataforma ya están en su sección del .env).
  envVars: [],
  docPath: 'docs/guides/ADS_ONBOARDING.md',
  steps: [
    {
      title: 'PASO 1 — Elegí las plataformas (paso anterior)',
      detail: 'En el paso «Plataformas publicitarias» marcá las redes donde querés publicar: Meta Ads (Facebook/Instagram), LinkedIn Ads, X Ads, TikTok Ads y Pinterest Ads. Si una aparece deshabilitada con «(sin cuenta conectada)», conectala primero desde «Cuentas de Ads» en el menú lateral del panel (/admin/ad-accounts) y volvé a este asistente.',
    },
    {
      title: 'PASO 2 — Copiá la Redirect URI en la app de la plataforma',
      detail: 'Cada tarjeta de este paso muestra su Redirect URI: {PANEL_URL}/admin/onboarding/ads/callback/<plataforma>. Copiala exacta (un solo carácter de más o de menos hace fallar el OAuth) y pegala en la app que administre las credenciales de esa plataforma. El link «Ir a [plataforma]» de cada tarjeta te lleva a su consola (Meta: business.facebook.com/settings, LinkedIn: linkedin.com/campaignmanager, X: ads.x.com, TikTok: ads.tiktok.com, Pinterest: ads.pinterest.com).',
    },
    {
      title: 'PASO 3 — Autorizá con permisos de administrador o anunciante',
      detail: 'Iniciá sesión en la plataforma con una cuenta que tenga permisos de administrador o anunciante sobre la cuenta publicitaria y autorizá el acceso. La plataforma te redirige de vuelta al panel con la conexión guardada.',
    },
    {
      title: 'PASO 4 — Probá la conexión',
      detail: 'En la tarjeta de cada plataforma tocá «Probar conexión»: el resultado (✅ u ❌ con el motivo) aparece en la misma tarjeta. Hoy el botón usa el conector local para verificar que la cuenta esté configurada; el OAuth real con cada plataforma requiere sus apps aprobadas.',
    },
    {
      title: 'PASO 5 — Continuá el onboarding',
      detail: 'Con al menos una plataforma en ✅, avanzá: elegí las cuentas publicitarias concretas en «Selección de cuentas publicitarias», definí moneda, zona horaria, presupuesto y audiencia, y finalizá en «Revisar y finalizar».',
    },
  ],
  pitfalls: [
    'Las cuentas publicitarias deben existir en la plataforma antes de conectar: el panel no crea cuentas nuevas por OAuth.',
    'Si la cuenta que autorizá no tiene rol de administrador o anunciante sobre la cuenta de ads, la conexión se crea pero sin acceso a campañas: reautorizá con la cuenta correcta.',
    'Si revocás el acceso desde la plataforma, la sincronización falla hasta reconectar desde «Cuentas de Ads».',
    'Ojo: las plataformas soportadas por este asistente son Meta, LinkedIn, X, TikTok y Pinterest; si usás otra red, fijate si tiene su propio asistente de conexión en el panel.',
  ],
};

// CANAL 1: email transaccional del sistema. Distinto del CANAL 2 de campañas
// (EMAIL_CAMPAIGNS_TUTORIAL, asistente «Configuración del canal de email»):
// este canal envía la comunicación interna del panel y NUNCA debe usarse para
// envíos masivos, porque los proveedores SMTP bloquean la cuenta por spam.
const EMAIL_SMTP_TUTORIAL: CredentialTutorial = {
  id: 'email-smtp',
  platform: 'Email del sistema (Canal 1: transaccional)',
  summary: 'Este es el Canal 1: el email interno del panel (confirmaciones, cotizaciones, alertas y reportes que envía el sistema a tu equipo y clientes). Se configura con SMTP o un servicio transaccional. Las campañas de marketing van por el Canal 2, en el asistente «Configuración del canal de email».',
  officialUrl: 'https://app.brevo.com/settings/keys/api',
  officialLabel: 'Claves SMTP de Brevo (ejemplo)',
  envVars: ['SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'SMTP_PASS', 'SMTP_SECURE'],
  docPath: 'docs/guides/EMAIL_CHANNEL.md',
  steps: [
    {
      title: 'PASO 1 — Confirmá que este es tu canal',
      detail: 'Este asistente configura el <strong>Canal 1</strong>: los emails que el panel manda solo (confirmaciones, avisos, cotizaciones, reportes). Si lo que querés es enviar <strong>campañas de marketing a una lista de contactos</strong>, no es acá: usá el asistente «Configuración del canal de email» (Canal 2), que soporta Brevo, Resend, Mailchimp y Reteia mailing. <strong>NUNCA uses este canal para envíos masivos:</strong> los proveedores SMTP bloquean la cuenta por spam y se cortan los avisos del sistema.',
    },
    {
      title: 'PASO 2 — Elegí el proveedor',
      detail: 'En el campo «Proveedor» elegí «SMTP (Gmail, Outlook, servidor propio)» si vas a usar credenciales SMTP, o el servicio transaccional que uses (SendGrid, Mailgun, Mailchimp/Mandrill, Brevo, Postmark, Resend): esos se conectan con API key en vez de usuario y contraseña.',
    },
    {
      title: 'PASO 3 — Rama SMTP: conseguí los 4 datos',
      detail: 'Anotá host, puerto, usuario y contraseña. Si usás el SMTP de tu hosting, los datos están en cPanel → Email → Cuentas → «Configurar»/«Connect devices». Si usás Outlook, host smtp.office365.com, puerto 587.',
    },
    {
      title: 'PASO 4 — Ejemplo Gmail: creá la contraseña de aplicación',
      detail: 'Gmail NO acepta la contraseña normal por SMTP. Con la verificación en dos pasos activada, entrá a myaccount.google.com/apppasswords, escribí un nombre (por ejemplo panel), tocá «Crear» y copiá la clave de 16 letras que aparece (son 4 grupos de 4, sin espacios). Datos de Gmail: host smtp.gmail.com, puerto 587, usuario tu dirección completa y TLS activado.',
    },
    {
      title: 'PASO 5 — Completá los campos',
      detail: 'Rama SMTP: pegá cada dato en su campo — «Dirección de envío» (desde qué casilla salen los emails), «Nombre remitente», «Servidor SMTP», «Puerto» (queda 587 por defecto), «Usuario» y «Contraseña» (o la contraseña de aplicación del PASO 4) — y dejá marcado «Usar TLS/SSL». Rama API: si elegiste SendGrid, Mailgun, Mailchimp, Brevo, Postmark o Resend, pegá la API key del panel de ese servicio en «API key» y, solo si el proveedor lo pide, la URL en «Endpoint (opcional)».',
      pasteTo: 'Contraseña',
    },
    {
      title: 'PASO 6 — Probá con «Email de prueba»',
      detail: 'En el campo «Email de prueba» escribí tu propia casilla y finalizá el asistente: el panel envía un email real de prueba al terminar. Si llega a spam, revisá SPF/DKIM de tu dominio.',
    },
  ],
  pitfalls: [
    '<strong>NUNCA uses este canal para envíos masivos o campañas:</strong> los proveedores SMTP suspenden la cuenta por spam al primer volumen y se cortan TODOS los avisos del sistema. Las campañas van por el Canal 2 (asistente «Configuración del canal de email»).',
    'Gmail bloquea el SMTP con la contraseña normal: hay que crear la «contraseña de aplicación» de 16 letras (requiere verificación en dos pasos activada). Copiala sin espacios.',
    'Si tu hosting bloquea el puerto 587, probá el 465 con SSL. El puerto 25 casi siempre está bloqueado en cloud hosting.',
    'Algunos proveedores y hosts limitan el envío por hora o por día; al superar el límite los emails fallan con «rate limited» sin aviso.',
    'Si configurás los dos canales con el mismo remitente, no pasa nada: son conexiones independientes; igual conviene usar remitentes distintos (p. ej. avisos@ para el sistema y novedades@ para campañas).',
  ],
};

// CANAL 2: email de campañas/marketing. Se embebe en el wizard email-channel
// (composer de campañas), no en el wizard email (Canal 1, transaccional).
const EMAIL_CAMPAIGNS_TUTORIAL: CredentialTutorial = {
  id: 'email-campaigns',
  platform: 'Email de campañas (Canal 2: marketing)',
  summary: 'Este es el Canal 2: el servicio con el que el panel envía campañas de marketing a tus listas de contactos desde el composer. Soporta Brevo, Resend, Mailchimp, SMTP propio y Reteia mailing (el servicio de campañas integrado). El email transaccional del sistema va por el Canal 1, en el asistente «Configuración de email».',
  // Es un conector multi-proveedor (Brevo/Resend/Mailchimp/SMTP/Reteia mailing):
  // los links oficiales de cada uno ya los muestra el paso del wizard.
  officialUrl: '',
  officialLabel: '',
  // Las credenciales se guardan cifradas en la base del panel (no en el .env).
  envVars: [],
  docPath: 'docs/guides/ENVIALOSIMPLE.md',
  steps: [
    {
      title: 'PASO 1 — Confirmá que este es tu canal',
      detail: 'Este asistente configura el <strong>Canal 2</strong>: los envíos de <strong>campañas de marketing</strong> a listas de contactos. Los avisos automáticos del sistema (confirmaciones, alertas, reportes) van por el Canal 1, en el asistente «Configuración de email». Los dos canales son independientes: configurar uno no toca el otro.',
    },
    {
      title: 'PASO 2 — Elegí el proveedor',
      detail: 'En el paso «Elegir proveedor» marcá el servicio que vas a usar para campañas: <strong>Brevo</strong>, <strong>Resend</strong>, <strong>Mailchimp (Mandrill)</strong>, <strong>SMTP propio</strong> o <strong>Reteia mailing</strong>. Este paso define qué campos de credenciales ves en el siguiente.',
    },
    {
      title: 'PASO 3 — Rama API key (Brevo, Resend, Mailchimp): conseguí la key',
      detail: 'Cada servicio te da la API key en su propia consola: Brevo en app.brevo.com → SMTP & API → API Keys (empieza con xkeysib-), Resend en resend.com/api-keys (empieza con re_), Mailchimp en Account → Extras → API keys. Pegala en «API key» de abajo. «Endpoint (opcional)» dejalo vacío salvo que tu proveedor use una URL regional o personalizada.',
      pasteTo: 'API key',
    },
    {
      title: 'PASO 4 — Rama SMTP propio: OJO con el volumen',
      detail: 'Si elegiste «SMTP propio», cargá host, puerto, usuario y contraseña como en cualquier servidor de salida. OJO: un SMTP común (Gmail, el de tu hosting) <strong>no está pensado para campañas</strong>: los proveedores bloquean la cuenta por spam al primer envío masivo. Usá esta rama solo con un servidor preparado para mailing.',
    },
    {
      title: 'PASO 5 — Rama Reteia mailing: servicio de campañas integrado',
      detail: '<strong>Reteia mailing no es el email del sistema:</strong> es un servicio de campañas tipo Mailchimp, integrado en el panel. La API key la conseguís en tu cuenta de Reteia mailing (sección API/integraciones, clave v4). Las campañas se crean y envían desde Marketing → Reteia mailing (<strong>/admin/settings/envialosimple/campaigns</strong>): gestionás listas, contactos, plantillas y envíos ahí. En este asistente solo verificás que la key funcione.',
      pasteTo: 'API key',
    },
    {
      title: 'PASO 6 — Completá remitente y probá',
      detail: 'Cargá el «Nombre identificatorio» (para reconocer la conexión dentro del panel), el «Nombre remitente» y el «Email remitente» (desde dónde se ven las campañas en la casilla del destinatario). En el paso «Test de envío»: Brevo, Resend, Mailchimp y SMTP mandan un email real de prueba al terminar el asistente; Reteia mailing hace un test de conexión (muestra la cuenta que respondió) porque sus envíos salen siempre como campaña.',
    },
  ],
  pitfalls: [
    '<strong>NUNCA mandes campañas por el Canal 1 (SMTP del sistema):</strong> los proveedores bloquean la cuenta por spam y se cortan los avisos del panel. Este Canal 2 existe para eso.',
    'Reteia mailing no envía emails sueltos de prueba: su test es de conexión. Para probar un envío real, creá una campaña de prueba a tu propia casilla desde /admin/settings/envialosimple/campaigns.',
    'Si tus campañas llegan a spam con SMTP propio, el problema casi nunca es el panel: revisá SPF, DKIM y DMARC del dominio remitente en tu DNS.',
    'Usar el mismo remitente en los dos canales confunde a los filtros anti-spam: dedicá una casilla al sistema (avisos@) y otra a campañas (novedades@).',
  ],
};

// CW-126 ext: usage guide for the generic CRM connector step (crm-connectors
// wizard). No dedicated wizard embed existed for the «Otro CRM» branch; Odoo is
// the worked example because its credentials are the ones operators ask about.
const CRM_GENERIC_TUTORIAL: CredentialTutorial = {
  id: 'crm-generic',
  platform: 'CRM genérico (API REST o webhook)',
  summary: 'Si tu CRM no está en la lista (HubSpot, Salesforce, Odoo, Slack), este paso guarda una conexión genérica vía API REST o webhook: URL base, método de autenticación y credenciales. Es una ficha genérica que el equipo técnico mapea después sobre tu CRM concreto.',
  // Conector genérico: no hay un portal único que linkear.
  officialUrl: '',
  officialLabel: '',
  // Las credenciales se guardan cifradas en la base del panel (no en el .env).
  envVars: [],
  docPath: 'docs/guides/CRM_GENERICO_MCP.md',
  steps: [
    {
      title: 'PASO 1 — Confirmá que vas por la rama genérica',
      detail: 'Este paso es para CRMs sin conector dedicado en el asistente. Si usás HubSpot, Salesforce u Odoo, volvé un paso atrás y elegí el suyo: tienen pantallas propias con los campos exactos que pide cada uno. La rama genérica también sirve como respaldo mientras no hay conector dedicado de tu proveedor.',
    },
    {
      title: 'PASO 2 — Conseguí los datos de conexión de tu CRM',
      detail: 'Tu proveedor te tiene que dar tres cosas: la <strong>URL base de la API</strong> (por ejemplo https://api.tucrm.com/v1), el <strong>método de autenticación</strong> (API key, Bearer token o usuario/contraseña) y la <strong>credencial</strong> correspondiente. Ejemplo trabajado con Odoo (si usás Odoo, mejor elegí su paso dedicado): activá el modo desarrollador en Ajustes, andá a tu perfil (arriba a la derecha) → Preferencias → Cuenta → Developer/API Key y generá la key; la URL es la de tu instancia (https://odoo.tuempresa.com) y la base de datos la ves en la pantalla de login.',
    },
    {
      title: 'PASO 3 — Elegí el tipo de autenticación',
      detail: 'En «Tipo de autenticación» marcá lo que pida tu proveedor: <strong>API key</strong> (la key va en un header o parámetro, según lo que indique su documentación), <strong>Bearer token</strong> (la key se manda como Authorization: Bearer …), <strong>Usuario y contraseña (Basic)</strong> (ambos se codifican en el header Authorization) o <strong>Sin autenticación</strong> (solo APIs internas o de prueba). Si no sabés cuál, buscá «authentication» en la documentación de la API de tu CRM.',
    },
    {
      title: 'PASO 4 — Completá la ficha',
      detail: 'Pegá la URL base en «URL base de la API» (sin barra final al final), la key o token en «API key / token» y, si tu proveedor pide headers propios (por ejemplo X-API-Version o un tenant), escribilos en «Headers extra», uno por línea en formato <strong>Clave: Valor</strong>. El «Nombre identificatorio» es solo para reconocer la conexión dentro del panel.',
      pasteTo: 'API key / token',
    },
    {
      title: 'PASO 5 — Guardá y entendé qué se habilita',
      detail: 'Finalizá el asistente para guardar la conexión cifrada. El botón «Test» verifica el modo esqueleto (que la ficha esté completa); las llamadas reales a la API de tu CRM se habilitan cuando las credenciales son válidas y el equipo técnico terminó el mapeo de campos.',
    },
  ],
  pitfalls: [
    'Esta es una <strong>ficha genérica</strong>: guardarla no sincroniza nada por sí solo; el mapeo de campos de tu CRM concreto lo hace el equipo técnico sobre esta configuración.',
    'La API key o token se cifra al guardarse, pero tratala como un secreto igual: si se filtra, revocála en la consola de tu proveedor y cargá una nueva.',
    'En «Headers extra» el formato es exacto — «Clave: Valor», con los dos puntos, uno por línea —; si falta el dos puntos el header se ignora.',
    'Si tu CRM es Odoo, no uses la rama genérica para producción: el paso dedicado ya pide URL, base de datos, usuario y API key en los campos correctos.',
  ],
};

const LANGUAGETOOL_TUTORIAL: CredentialTutorial = {
  id: 'languagetool',
  platform: 'LanguageTool (revisión gramatical)',
  summary: 'El asistente de gramática corrige textos en español e inglés con LanguageTool. El servicio público es gratis con límites; el premium o self-hosted quita límites.',
  officialUrl: 'https://languagetool.org/',
  officialLabel: 'Sitio de LanguageTool',
  // La key y la URL del servicio se guardan en la base del panel (no en el .env).
  envVars: [],
  docPath: 'docs/guides/GRAMMAR.md',
  steps: [
    {
      title: 'PASO 1 — Elegí el modo de uso',
      detail: 'Hay tres opciones: usar el servicio público de LanguageTool (gratis, con límites), usarlo con una API key premium (más volumen) o correr tu propio servidor (self-hosted, sin límites ni datos que salgan de tu infra).',
    },
    {
      title: 'PASO 2 — Rama pública o premium: el endpoint cloud',
      detail: 'El endpoint público de LanguageTool es https://api.languagetool.org/api/v2/check y se usa SIN API key, con los límites gratuitos (~20 consultas por minuto). Si querés más volumen, contratá un plan «Proofreading API» en languagetool.org/proofreading-api: la API key aparece ahí mismo, en tu cuenta. OJO: el plan premium normal del corrector NO incluye token de API, es un producto aparte. Si tenés key, pegala en «API key (opcional)» de abajo; si no, dejalo vacío que funciona igual con límites.',
      pasteTo: 'API key (opcional)',
    },
    {
      title: 'PASO 3 — Rama self-hosted: levantá tu servidor',
      detail: 'Si preferís servirlo vos, instalá LanguageTool (requiere Java y ~2 GB de RAM) y exponé el endpoint /v2/check. El valor por defecto del campo «Endpoint» es http://localhost:8081/v2/check, que es donde queda un servidor local estándar.',
    },
    {
      title: 'PASO 4 — Completá el endpoint y seguí',
      detail: 'Dejá «Endpoint» apuntando al servidor que elijas (el cloud público, tu servidor local o el tuyo propio) y avanzá. En el paso «Fallbacks» podés sumar Ollama o el cloud como respaldo si el primario falla, y en «Comportamiento» definís el «Idioma por defecto» y si querés «Revisión automática en el editor WYSIWYG».',
    },
  ],
  pitfalls: [
    'El valor por defecto funciona sin nada: con «API key (opcional)» vacío el corrector usa el servicio público gratis, solo con límites de velocidad.',
    'La API pública limita por IP: en un servidor compartido con mucho tráfico puede responder 429 (demasiadas solicitudes); en ese caso usá key premium o self-hosting.',
    'El self-hosting requiere Java y ~2 GB de RAM; sin esos recursos el servicio tarda o no levanta.',
    'Si no configurás fallbacks en el paso «Fallbacks» y el servidor primario está caído, el corrector simplemente no responde: no hay aviso de error en el editor.',
  ],
};

const SEO_TUTORIAL: CredentialTutorial = {
  id: 'seo',
  platform: 'Datos de Search Console y SEO',
  summary: 'El módulo SEO cruza Search Console (clics e impresiones reales), DataForSEO (volumen de búsqueda) y Google Trends para priorizar mejoras. La conexión con Search Console se hace con una cuenta de servicio de Google Cloud a la que le das permiso sobre la propiedad.',
  officialUrl: 'https://support.google.com/webmasters/answer/10227574',
  officialLabel: 'Verificación de sitios con cuenta de servicio (doc oficial)',
  // Las credenciales (JSON de cuenta de servicio, login DataForSEO) se cargan
  // en la UI del módulo SEO (no en el .env).
  envVars: [],
  docPath: 'docs/guides/SEO_ASSISTANT.md',
  steps: [
    {
      title: 'PASO 1 — Entrá a Google Cloud Console',
      detail: 'Abrí https://console.cloud.google.com con tu cuenta de Google (la misma con la que verificaste el dominio en Search Console). Si te pide aceptar términos, aceptalos.',
    },
    {
      title: 'PASO 2 — Creá un proyecto (si no tenés uno)',
      detail: 'Arriba a la izquierda, al lado del logo de Google Cloud, hay un recuadro que dice «Seleccionar un proyecto». Clic ahí → arriba a la derecha «NUEVO PROYECTO» → en «Nombre del proyecto» escribí uno (ej: reteia) → «CREAR». Esperá ~30 segundos, tocá la campanita arriba a la derecha y cuando diga que el proyecto se creó, volvé al recuadro de arriba a la izquierda y seleccionalo.',
    },
    {
      title: 'PASO 3 — Habilitá la Search Console API',
      detail: 'Tocá el menú hamburguesa (≡, arriba a la izquierda) → «APIs y servicios» → «Biblioteca». En el buscador escribí: Google Search Console API. Clic en el resultado que aparece (logo de una lupa) → botón azul «HABILITAR». Esperá hasta que diga «API habilitada».',
    },
    {
      title: 'PASO 4 — Creá la cuenta de servicio',
      detail: 'Menú hamburguesa (≡) → «IAM y administración» → «Cuentas de servicio». Arriba a la derecha, botón «+ CREAR CUENTA DE SERVICIO». En «Nombre de la cuenta de servicio» escribí uno, ej: reteia-pagina (el ID se completa solo). Clic en «CREAR Y CONTINUAR». En la pantalla «Otorga a esta cuenta de servicio acceso al proyecto» NO elijas nada (no hace falta ningún rol) → clic «CONTINUAR» → clic «HECHO».',
    },
    {
      title: 'PASO 5 — Descargá la clave JSON',
      detail: 'En la lista de cuentas de servicio, clic sobre el nombre que creaste. Arriba, pestaña «CLAVES». Botón «AGREGAR CLAVE» → «Crear clave nueva». Elegí «JSON» y tocá «CREAR». Se descarga un archivo .json (en Chrome aparece abajo a la izquierda). Guardalo bien: no se puede volver a bajar.',
    },
    {
      title: 'PASO 6 — Abrí el JSON y encontrá el email',
      detail: 'Abrí el archivo descargado con el Bloc de notas (clic derecho sobre el archivo → «Abrir con» → «Bloc de notas»). Buscá la línea que dice "client_email". El valor es un email que termina en @proyecto.iam.gserviceaccount.com — por ejemplo: reteia-pagina@reteia.iam.gserviceaccount.com. ESE email es el que Google llama «principal»: es el que vas a autorizar en el próximo paso. Dejá el archivo abierto.',
    },
    {
      title: 'PASO 7 — Copiá todo el JSON',
      detail: 'Con el archivo abierto en el Bloc de notas, presioná Ctrl+A (selecciona todo) y Ctrl+C (copia).',
      pasteTo: 'Service account JSON',
    },
    {
      title: 'PASO 8 — Autorizá el email en Search Console',
      detail: 'Abrí https://search.google.com/search-console con la MISMA cuenta de Google. Arriba a la izquierda, en el selector de propiedad, elegí tu sitio. En el menú lateral, tocá el ÚLTIMO ítem: «Configuración». Pestaña «Usuarios y permisos». Botón «AGREGAR USUARIO». En el campo de email pegá el client_email del PASO 6. En «Nivel de permiso» desplegá y elegí «Propietario» (es la última opción, abajo de todo). Confirmá.',
    },
    {
      title: 'PASO 9 — Pegá todo en el panel y guardá',
      detail: 'Volvé al asistente del panel: en «Service account JSON» pegá el contenido completo del archivo (Ctrl+V). En «Site URL» escribí una de estas dos: sc-domain:mimarca.com si en Search Console tu propiedad es tipo «Dominio», o https://mimarca.com/ (con barra final al final) si es tipo «Prefijo de URL». Usá TU dominio real, el mismo que verificaste en Search Console. Guardá.',
    },
    {
      title: 'PASO 10 — (Opcional) DataForSEO para volumen de búsqueda',
      detail: 'En https://dataforseo.com creá una cuenta, dentro del panel abrí «API Access» y copiá el Login y la Password. En el asistente, pegá el Login en «Login» y la Password en «Password»: son el par usuario:contraseña que pide el módulo. Sin DataForSEO el asistente funciona igual, solo sin datos de volumen de búsqueda.',
      pasteTo: 'Password',
    },
  ],
  pitfalls: [
    'Si en el PASO 8 no ves el botón «AGREGAR USUARIO», la cuenta de Google que estás usando NO es propietaria de la propiedad en Search Console: entrá con la cuenta con la que verificaste el dominio.',
    'En el PASO 8 elegí «Propietario» o como mínimo «Usuario completo». «Usuario restringido» NO puede usar la API: la sincronización falla con error 403.',
    'Si tu propiedad es tipo «Dominio» (sc-domain:), el usuario se agrega a nivel de dominio y cubre todos los subdominios. Si es «Prefijo de URL», el permiso no se hereda: agregá el email por separado si usás www u otro subdominio.',
    'El JSON contiene una clave privada: cualquiera que lo tenga puede leer tu Search Console. Guardalo como un secreto, nunca en el repositorio ni en un mail.',
    'DataForSEO cobra por llamada: la primera sincronización grande puede consumir saldo; probá con un sitio chico primero.',
  ],
};

const RESEARCH_TUTORIAL: CredentialTutorial = {
  id: 'research',
  platform: 'Fuentes de investigación (citas)',
  summary: 'El módulo de investigación busca en la web y académico para citar fuentes verificables. Soporta Tavily, SerpAPI, Firecrawl y SearxNG (self-hosted).',
  officialUrl: 'https://app.tavily.com/',
  officialLabel: 'Panel de API de Tavily',
  // Las keys de los proveedores se guardan encriptadas en la base del panel.
  envVars: [],
  docPath: 'docs/guides/RESEARCH_CITATIONS.md',
  steps: [
    {
      title: 'PASO 1 — Elegí el proveedor por defecto (paso anterior)',
      detail: 'En el paso «Proveedor por defecto» elegí quién busca primero: «DuckDuckGo Lite» es gratis y no necesita API key (ideal para arrancar, con resultados más limitados); Tavily, SerpAPI y Firecrawl dan mejores resultados pero necesitan las claves que cargás en este paso; «SearxNG (self-hosted)» es gratis si lo hosteás vos.',
    },
    {
      title: 'PASO 2 — Tavily: copiá la key del dashboard',
      detail: 'Registrate en app.tavily.com. Apenas entrás, el dashboard principal muestra tu API key (empieza con tvly-): copiala y pegala en «Tavily API key» de abajo. El plan gratuito da 1000 créditos por mes.',
      pasteTo: 'Tavily API key',
    },
    {
      title: 'PASO 3 — SerpAPI: copiá la «Private API Key»',
      detail: 'En serpapi.com/manage-api-key encontrás tu «Private API Key» (solo visible ahí, para tu cuenta). Copiala y pegala en «SerpAPI key». El plan gratuito da 100 búsquedas por mes; cada búsqueda consume 1 crédito.',
      pasteTo: 'SerpAPI key',
    },
    {
      title: 'PASO 4 — Firecrawl: generá la key fc-',
      detail: 'Registrate en firecrawl.dev, entrá al dashboard → «API Keys» y generá una key (empieza con fc-). Pegala en «Firecrawl API key» y dejá «Firecrawl endpoint» en su valor por defecto (https://api.firecrawl.dev/v1).',
      pasteTo: 'Firecrawl API key',
    },
    {
      title: 'PASO 5 — SearxNG self-hosted (si lo elegiste)',
      detail: 'Si elegiste SearxNG, completá el paso «SearxNG» del asistente: pegá la «URL de SearxNG» de tu instancia sin barra final al final (por ejemplo https://buscador.tuempresa.com). Tu instancia necesita salida a internet para consultar los motores.',
      pasteTo: 'URL de SearxNG',
    },
  ],
  pitfalls: [
    'Sin ningún proveedor con key (o SearxNG configurado), el módulo de investigación devuelve resultados vacíos; no hay fallback a Google directo.',
    'SerpAPI cobra por búsqueda (100 gratis/mes): las investigaciones grandes consumen saldo rápido; priorizá Tavily como proveedor principal.',
    'SearxNG self-hosted necesita salida a internet del servidor y, para algunos motores, proxies rotativos si hay mucho volumen.',
  ],
};

const COPYLEAKS_TUTORIAL: CredentialTutorial = {
  id: 'copyleaks',
  platform: 'Copyleaks (plagio y IA)',
  summary: 'Copyleaks detecta plagio y contenido generado por IA en los textos del panel. Requiere una API key del dashboard de Copyleaks.',
  officialUrl: 'https://app.copyleaks.com/',
  officialLabel: 'Dashboard de Copyleaks',
  // La API key de Copyleaks se guarda en la base del panel (no en el .env).
  envVars: [],
  docPath: 'docs/guides/PLAGIARISM.md',
  steps: [
    {
      title: 'PASO 1 — Creá tu cuenta de Copyleaks',
      detail: 'Registrate en copyleaks.com con tu email de trabajo y confirmá el correo de verificación.',
    },
    {
      title: 'PASO 2 — Entrá al API Dashboard y copiá la key',
      detail: 'Iniciá sesión en app.copyleaks.com. En el menú de tu cuenta (arriba a la derecha) abrí «API Dashboard»: ahí está tu API key, lista para copiar con el ícono de copiar. Si esa sección no aparece, tu cuenta no tiene un plan con acceso a la API: el acceso API es un producto aparte que se contrata en copyleaks.com (planes de integración).',
    },
    {
      title: 'PASO 3 — Pegá la key en el panel',
      detail: 'Volvé al asistente del panel y pegá la key en «API key Copyleaks» de abajo, sin espacios al inicio ni al final.',
      pasteTo: 'API key Copyleaks',
    },
    {
      title: 'PASO 4 — Revisá el endpoint y guardá',
      detail: 'Dejá «Endpoint Copyleaks» en su valor por defecto (https://api.copyleaks.com/v2) salvo que tu cuenta use otro entorno, y guardá para activar los chequeos.',
    },
  ],
  pitfalls: [
    'La detección de IA es probabilística: textos técnicos o muy formales pueden dar falsos positivos; revisá siempre los fragmentos marcados.',
    'Los créditos de Copyleaks se consumen por página revisada; un backlog grande puede agotar el plan mensual.',
    'Tratá la API key como un secreto: con ella cualquiera puede consumir los créditos de tu cuenta.',
  ],
};

const SEARCH_VERIFICATION_TUTORIAL: CredentialTutorial = {
  id: 'search-verification',
  platform: 'Verificación de buscadores',
  summary: 'Verificar el dominio demuestra a Google y Bing que el sitio es tuyo. El token de verificación lo genera la consola del buscador (no el panel): lo copiás de ahí, lo pegás en este asistente, lo publicás en tu DNS o sitio y el último clic en «Verificar» lo confirma.',
  officialUrl: 'https://search.google.com/search-console',
  officialLabel: 'Google Search Console',
  envVars: [],
  docPath: 'docs/guides/SEARCH_VERIFICATION.md',
  steps: [
    {
      title: 'PASO 1 — Entendé qué genera el token',
      detail: 'El token de verificación lo crea el buscador, no este panel ni vos: es un código que Google o Bing te muestran al agregar el sitio a su consola, para que lo publiques en un lugar donde solo el dueño del dominio puede ponerlo (el DNS o la raíz del sitio). Sin pasar por la consola del buscador primero, no hay token que copiar.',
    },
    {
      title: 'PASO 2 — Google: agregá la propiedad',
      detail: 'Entrá a search.google.com/search-console con tu cuenta de Google y tocá «Agregar propiedad». Elegí el tipo: «Dominio» (verifica todo el dominio, con y sin www, pero SOLO por DNS) o «Prefijo de URL» (un subdominio puntual, por DNS o archivo HTML). Escribí el dominio y confirmá.',
    },
    {
      title: 'PASO 3 — Bing: agregá el sitio',
      detail: 'Entrá a bing.com/webmasters con tu cuenta Microsoft y tocá «Agregar un sitio». Si el sitio ya está verificado en Google Search Console, podés importarlo desde ahí y queda verificado sin hacer nada más; si no, elegí «Agregar un sitio» manualmente.',
    },
    {
      title: 'PASO 4 — Completá buscador y dominio en este asistente',
      detail: 'En el primer paso de este asistente elegí el «Buscador» (Google Search Console o Bing Webmaster Tools) y escribí el «Dominio raíz» sin https ni barra (por ejemplo example.com). Tiene que ser el mismo dominio que pusiste en la consola del buscador.',
    },
    {
      title: 'PASO 5 — Elegí el método',
      detail: 'En «Método» elegí «Registro DNS TXT (recomendado)» si tenés acceso a la zona DNS del dominio, o «Archivo HTML en la raíz» si podés subir archivos a la raíz del sitio. Ojo: si en Google elegiste el tipo «Dominio», SOLO admite DNS; el archivo HTML solo sirve para «Prefijo de URL».',
    },
    {
      title: 'PASO 6 — Copiá el token que te dio la consola',
      detail: 'Google muestra un registro TXT cuyo valor empieza con google-site-verification= y una cadena larga; copiá el valor COMPLETO, con el prefijo incluido. Bing muestra su valor según el método elegido (XML, meta tag, CNAME o DNS TXT). Si la propiedad ya existía y no ves el token: en Google, menú lateral «Configuración» → «Verificación de la propiedad»; en Bing, «Configuración del sitio» → «Verificación».',
    },
    {
      title: 'PASO 7 — Pegá el token acá',
      detail: 'Pegá el token completo en «Token de verificación» de abajo, tal cual lo copiaste. Al avanzar, el asistente te muestra en «Publicá la verificación» el registro exacto que tenés que crear (tipo, host y valor), para que no armes nada a mano.',
      pasteTo: 'Token de verificación',
    },
    {
      title: 'PASO 8 — Publicá el registro en tu DNS o sitio',
      detail: 'Con el registro que te muestra el asistente: en la zona DNS de tu dominio creá un registro TXT en la raíz (host @) con ese valor exacto, o subí el archivo HTML a la raíz del sitio con el nombre exacto que indique la consola del buscador. La propagación del DNS puede tardar desde minutos hasta horas.',
    },
    {
      title: 'PASO 9 — Tocá «Verificar» en la consola del buscador',
      detail: 'Último paso y el único que confirma todo: volvé a Search Console o Bing Webmaster Tools y tocá «Verificar». Si el DNS ya propagó, queda verificado al instante. Después cerrá este asistente y en /admin/search-verification marcá el dominio como verificado para que el panel lo tenga en cuenta.',
    },
    {
      title: 'PASO 10 — Qué pasa cuando apretás «Siguiente» y «Guardar y finalizar»',
      detail: 'Los clics del asistente <strong>guardan el registro local, no verifican el dominio</strong>. Cada «Siguiente» persiste los datos del paso (dominio, buscador, método y token) en la base del panel; el último, «Guardar y finalizar», crea el registro de verificación en Reteia con estado pendiente y queda administrable desde /admin/search-verification. La verificación real la confirma siempre el buscador en su consola (PASO 9), nunca este panel: si guardaste pero el DNS o el archivo no están publicados, el registro queda guardado igual, solo que no verifica hasta que el buscador lo acepte.',
    },
  ],
  pitfalls: [
    'Un token inventado o «de ejemplo» nunca verifica: tiene que ser exactamente el que te mostró la consola del buscador. El panel no puede generarlo.',
    'Si «Verificar» falla recién creado el registro DNS, esperá: la propagación puede tardar horas. Reintentá desde la consola del buscador sin cambiar nada.',
    'En el método DNS el TXT va en la raíz (host @). Si lo creás en un subdominio (www o panel), la verificación del tipo «Dominio» no lo encuentra.',
    'Si no ves la propiedad en la consola, estás con otra cuenta de Google/Microsoft: la verificación y los permisos quedan atados a la cuenta que la creó.',
    'Cada buscador verifica por separado: verificar en Google no verifica en Bing (salvo la importación de Bing desde Google Search Console).',
  ],
};

const BLUESKY_TUTORIAL: CredentialTutorial = {
  id: 'bluesky',
  platform: 'Bluesky',
  summary: 'El conector de Bluesky publica y lee posts desde una cuenta dedicada mediante App Passwords (no hace falta tu contraseña principal).',
  officialUrl: 'https://bsky.app/settings/app-passwords',
  officialLabel: 'App Passwords de Bluesky',
  envVars: ['BLUESKY_SERVICE'],
  docPath: 'docs/guides/BLUESKY_SETUP.md',
  steps: [
    {
      title: 'PASO 1 — Creá o elegí la cuenta de Bluesky',
      detail: 'Abrí <a href="https://bsky.app" target="_blank" rel="noopener noreferrer">bsky.app</a> y tocá <strong>Create account</strong> (si ya tenés una cuenta dedicada a la marca, iniciá sesión con esa). Completá email, contraseña y fecha de nacimiento, y elegí tu handle: es el usuario en formato <strong>tumarca.bsky.social</strong>. Anotá el handle completo, con el .bsky.social incluido, porque lo vas a pegar en el campo «Handle» del panel.',
      pasteTo: 'Handle',
    },
    {
      title: 'PASO 2 — Verificá tu email (si no, el paso 3 no aparece)',
      detail: 'Bluesky NO deja crear App Passwords si tu email no está verificado. Mirá tu casilla de correo: tenés un email de Bluesky con un botón <strong>Verify email</strong> (fijate también en spam). Para chequearlo desde Bluesky: tocá tu avatar (arriba a la izquierda) → <strong>Settings</strong> → <strong>Privacy and security</strong>; ahí se ve si el email ya está verificado o si hay que reenviar la verificación.',
    },
    {
      title: 'PASO 3 — Generá el App Password',
      detail: 'Entrá directo a <a href="https://bsky.app/settings/app-passwords" target="_blank" rel="noopener noreferrer">bsky.app/settings/app-passwords</a> (o navegá desde Bluesky: avatar arriba a la izquierda → <strong>Settings</strong> → <strong>Privacy and security</strong> → <strong>App passwords</strong>). Tocá el botón <strong>Add App Password</strong> y escribí el nombre <strong>mimarca</strong>. Te muestra una clave de 4 grupos de letras separados por guiones (por ejemplo aaaa-bbbb-cccc-dddd): copiala de inmediato con el ícono de copiar, porque Bluesky la muestra UNA SOLA VEZ y después no vuelve a aparecer.',
      pasteTo: 'App Password',
    },
    {
      title: 'PASO 4 — Pegá handle y App Password en el panel',
      detail: 'En el campo «Handle» pegá tu usuario completo (por ejemplo <strong>mimarca.bsky.social</strong>) y en «App Password» pegá la clave del paso anterior. Dejá el servidor PDS en <strong>bsky.social</strong>, salvo que tu cuenta viva en otro servidor (si fuera tu caso, tu instancia te lo habría dicho al registrarte).',
    },
    {
      title: 'PASO 5 — Guardá y probá',
      detail: 'Tocá <strong>Guardar</strong> en el asistente y después usá su botón de prueba: publica un post de control en Bluesky y lo borra solo para confirmar que todo funciona. Si querés verlo con tus ojos, mirá el perfil de la cuenta unos segundos después de apretar Probar.',
    },
  ],
  pitfalls: [
    'Si entraste a App passwords y no ves «Add App Password» sino un aviso sobre el email, es porque tu email no está verificado: hacé el paso 2 y volvé.',
    'El App Password se muestra una sola vez y no se puede recuperar: si lo perdiste, volvé a App passwords, tocá «mimarca» en la lista y borralo (Delete), y creá uno nuevo.',
    'Si la cuenta tiene doble factor (2FA), los App Passwords funcionan igual; no te va a pedir ningún código adicional.',
    'Si usás un dominio propio como handle (ej. @tumarca.com), puede tardar en reflejarse; mientras tanto usá el handle .bsky.social en el panel.',
  ],
};

const MASTODON_TUTORIAL: CredentialTutorial = {
  id: 'mastodon',
  platform: 'Mastodon',
  summary: 'Mastodon es federado: cada cuenta vive en una instancia (servidor). El conector registra una app OAuth en tu instancia y publica con tu autorización.',
  officialUrl: 'https://joinmastodon.org/',
  officialLabel: 'Directorio de instancias de Mastodon',
  envVars: ['MASTODON_ENABLED', 'MASTODON_CLIENT_NAME', 'MASTODON_REDIRECT_URI', 'MASTODON_DEFAULT_INSTANCE', 'MASTODON_SCOPE'],
  docPath: 'docs/guides/MASTODON_SETUP.md',
  steps: [
    {
      title: 'PASO 1 — Elegí o creá tu cuenta en una instancia',
      detail: 'Mastodon no es un único sitio: cada cuenta vive en una instancia (un servidor). Si ya tenés una, usala; si no, abrí <a href="https://joinmastodon.org/" target="_blank" rel="noopener noreferrer">joinmastodon.org</a> y tocá <strong>Find a server</strong> para elegir una (por ejemplo mastodon.social o una de tu país). Tu identidad queda como <strong>@usuario@instancia</strong> (por ejemplo @mimarca@masto.es): anotá solo la parte de la instancia (masto.es) porque la vas a pegar en el campo «Instancia» del panel.',
      pasteTo: 'Instancia',
    },
    {
      title: 'PASO 2 — Entrá a la sección de aplicaciones de tu instancia',
      detail: 'Con la sesión iniciada en TU instancia (no en otra), entrá directo a la dirección <strong>https://tu-instancia/settings/applications</strong> (reemplazá «tu-instancia» por la tuya, por ejemplo https://masto.es/settings/applications). Si preferís navegar: tocá el menú ≡ (las tres rayitas, arriba a la derecha) → <strong>Preferences</strong> (Preferencias) y en la columna de la izquierda tocá <strong>Development</strong>.',
    },
    {
      title: 'PASO 3 — Creá la aplicación «mimarca»',
      detail: 'Tocá el botón <strong>New application</strong>. Completá: <strong>Application name</strong> → escribí <strong>mimarca</strong>; <strong>Application website</strong> → la dirección de tu panel; <strong>Redirect URI</strong> → la dirección EXACTA que muestra este asistente (copiala del panel y pegala tal cual); y en <strong>Scopes</strong> marcá las casillas <strong>read</strong>, <strong>write</strong> y <strong>follow</strong>. Terminá tocando <strong>Submit</strong>.',
    },
    {
      title: 'PASO 4 — Copiá la Client key y la Client secret',
      detail: 'Después de Submit vas a ver la app «mimarca» en la lista: tocá su nombre para abrirla. Ahí están dos claves: <strong>Client key</strong> (también llamada client ID) y <strong>Client secret</strong>. Copiá ambas y pegalas en los campos que pide este asistente. OJO: si dejás la página, el secret no se vuelve a mostrar completo; guardalas en el momento.',
    },
    {
      title: 'PASO 5 — Autorizá la app con tu cuenta',
      detail: 'Volvé al panel y tocá el botón <strong>Conectar</strong>: se abre tu instancia de Mastodon pidiendo permiso. Tocá <strong>Authorize</strong> (Autorizar). Al volver al panel, el token queda guardado y el asistente puede publicar con tu cuenta.',
    },
    {
      title: 'PASO 6 — Publicá un post de prueba',
      detail: 'Usá el botón <strong>Enviar prueba</strong> del asistente: publica un toot de control y lo borra solo para verificar que tenés permiso de escritura. Si aparece en tu perfil de Mastodon unos segundos, ya está.',
    },
  ],
  pitfalls: [
    'Cada instancia es un servidor distinto: el Redirect URI tiene que coincidir EXACTAMENTE con el que registraste (mismo http o https, misma barra final incluida). Si difiere en un solo carácter, la autorización falla con «redirect_uri mismatch».',
    'Algunas instancias moderadas revisan las apps nuevas a mano o limitan registros: si no aparece «New application», escribile a los administradores de la instancia.',
    'El «Client key» de Mastodon es lo que otras plataformas llaman «Client ID»: si un campo del panel dice Client ID, pegá ahí la Client key.',
    'Los límites de publicación (cuántos toots por día podés hacer) los pone TU instancia, no el panel: si te llega un error de rate limit, es la instancia pidiendo que esperes.',
  ],
};

const TELEGRAM_TUTORIAL: CredentialTutorial = {
  id: 'telegram',
  platform: 'Telegram (bot)',
  summary: 'El canal de Telegram usa un bot creado con @BotFather. El bot responde mensajes entrantes y puede enviar avisos desde el panel.',
  officialUrl: 'https://core.telegram.org/bots',
  officialLabel: 'Documentación de bots de Telegram',
  envVars: ['TELEGRAM_WEBHOOK_SECRET'],
  docPath: 'docs/guides/TELEGRAM.md',
  steps: [
    {
      title: 'PASO 1 — Abrí un chat con @BotFather',
      detail: 'Abrí Telegram en el celular o en <a href="https://web.telegram.org" target="_blank" rel="noopener noreferrer">web.telegram.org</a>. En el buscador escribí <strong>@BotFather</strong> (es la cuenta oficial: tiene tilde azul de verificada). Tocá <strong>Start</strong> (o enviá /start) y después escribí el comando <strong>/newbot</strong> y mandalo.',
    },
    {
      title: 'PASO 2 — Elegí nombre y usuario del bot',
      detail: 'BotFather te pide dos cosas, una tras otra. Primero el <strong>nombre</strong> a mostrar: poné el nombre de tu marca. Después el <strong>username</strong>: tiene que terminar en <strong>bot</strong> y ser único en todo Telegram (por ejemplo mimarca_bot o mimarca_avisos_bot); si está ocupado te avisa y probá otro. Cuando lo acepta, BotFather responde con un mensaje que incluye el <strong>token</strong>.',
    },
    {
      title: 'PASO 3 — Copiá el token y pegalo en el panel',
      detail: 'El token tiene formato <strong>números:letras-y-números</strong> (por ejemplo 123456789:AAEk...). Copialo entero, desde el primer número hasta el final, y pegalo en el campo «Token del bot» del asistente. Tratalo como una contraseña: con ese código cualquiera controla tu bot.',
      pasteTo: 'Token del bot',
    },
    {
      title: 'PASO 4 — Escribile a tu bot para que exista el chat',
      detail: 'Un bot de Telegram NO puede escribirle primero a nadie: alguien tiene que iniciar la conversación. Buscá tu bot por su username (el del paso 2), tocá <strong>Start</strong> o enviale cualquier mensaje («hola» alcanza).',
    },
    {
      title: 'PASO 5 — Conseguí el chat ID',
      detail: 'Volvé al asistente y tocá <strong>Detectar chat ID</strong>: el panel lee el mensaje que le mandaste y completa el número solo. Si el botón no encuentra nada, fijate que le hayas escrito al bot DESPUÉS de crearlo; si sigue sin aparecer, esperá un minuto y reintentá.',
      pasteTo: 'Chat ID',
    },
    {
      title: 'PASO 6 — Activá el webhook y probá',
      detail: 'Con la URL pública de tu panel ya configurada, el asistente registra el <strong>webhook</strong> solo (es la forma en que Telegram avisa al panel cuando llega un mensaje). El «secreto» es opcional y sirve para validar que los avisos vienen de verdad de Telegram. Guardá y usá el botón de prueba para que el bot te mande un mensaje.',
    },
  ],
  pitfalls: [
    'Si el token quedó expuesto o lo perdiste, escribile a @BotFather el comando <strong>/revoke</strong>, elegí el bot y te da uno nuevo: el viejo deja de funcionar al instante.',
    'Si «Detectar chat ID» no encuentra nada, casi siempre es porque nadie le escribió al bot todavía: mandale un «hola» y reintentá (paso 4).',
    'En grupos, el bot por defecto no lee los mensajes: agregalo como miembro y, si no responde, escribile a @BotFather el comando /setprivacy y ponelo en <strong>Disable</strong> para que lea todo lo del grupo.',
    'El webhook necesita que el panel tenga una URL pública con HTTPS; en la PC de prueba local (localhost) Telegram no puede avisarle nada al panel.',
  ],
};

const REDDIT_TUTORIAL: CredentialTutorial = {
  id: 'reddit',
  platform: 'Reddit',
  summary: 'El conector de Reddit publica posts y comentarios con una app registrada en Reddit Apps (OAuth 2.0 con PKCE).',
  officialUrl: 'https://www.reddit.com/prefs/apps',
  officialLabel: 'Reddit Apps (preferencias)',
  envVars: ['REDDIT_ENABLED', 'REDDIT_CLIENT_ID', 'REDDIT_REDIRECT_URI'],
  docPath: 'docs/guides/REDDIT.md',
  steps: [
    {
      title: 'PASO 1 — Pedí acceso para crear apps (obligatorio desde noviembre 2025)',
      detail: 'Reddit cambió las reglas: ya no alcanza con entrar a la página de apps, primero hay que pedir permiso. Completá el formulario de Reddit para obtener credenciales de API (el <strong>Developer Support / API access form</strong>, que se accede desde la documentación para desarrolladores de Reddit). Explicá que vas a publicar contenido de tu propia marca. La aprobación puede tardar días: sin ella, el paso 2 no te va a mostrar el botón para crear la app.',
    },
    {
      title: 'PASO 2 — Creá la app en Reddit',
      detail: 'Con la cuenta que va a publicar, iniciá sesión en Reddit y entrá directo a <a href="https://www.reddit.com/prefs/apps" target="_blank" rel="noopener noreferrer">reddit.com/prefs/apps</a>. Bajá hasta el FINAL de la página y tocá <strong>create another app…</strong> (o «create app…» si no tenés ninguna). Completá: <strong>name</strong> → escribí <strong>mimarca</strong>; <strong>type</strong> → elegí <strong>web app</strong>; <strong>redirect uri</strong> → la dirección EXACTA que muestra este asistente (copiala del panel y pegala tal cual, sin agregar ni sacar nada). Terminá tocando <strong>create app</strong>.',
    },
    {
      title: 'PASO 3 — Copiá el client ID',
      detail: 'Tu app aparece en la misma página. El <strong>client ID</strong> es la cadena corta que está justo DEBAJO del nombre de la app, al lado del texto «web app» (son unos 14 caracteres). No confundir con el <strong>secret</strong>, que aparece en la línea de abajo y para este flujo NO se usa. Copiá solo el ID y pegalo en el campo «Client ID» del asistente.',
      pasteTo: 'Client ID',
    },
    {
      title: 'PASO 4 — Autorizá la cuenta',
      detail: 'Volvé al panel y tocá <strong>Conectar</strong>: se abre Reddit pidiendo que autorices la app con tu cuenta. Tocá <strong>Allow</strong>. Al volver al asistente, el token queda guardado y el panel ya puede publicar por vos.',
    },
    {
      title: 'PASO 5 — Elegí el subreddit y probá',
      detail: 'En el campo de subreddit escribí el nombre SIN la «r/» y sin espacios (por ejemplo <strong>emprendedores</strong>, no «r/emprendedores»). Antes de publicar en serio, usá el botón de prueba con un post de broma en tu propio perfil o un subreddit propio, para confirmar que los permisos funcionan.',
    },
  ],
  pitfalls: [
    'Si bajaste hasta el final de reddit.com/prefs/apps y NO ves «create another app…», es porque Reddit todavía no te aprobó el acceso a la API (paso 1): no hay nada roto, falta el permiso.',
    'Reddit exige que el redirect URI registrado sea IDÉNTICO al que usa el panel; un solo carácter de diferencia (http vs https, barra final) rompe el flujo con «redirect_uri mismatch».',
    'El client ID NO es el secret: para esta app «web app» el panel solo usa el ID (el flujo es seguro sin secret). Si pegaste el secret, el conector no funciona.',
    'Si al publicar te da <strong>error 403</strong>, casi nunca es del panel: es que ese subreddit exige karma mínimo o cuenta antigua. Probá en otro subreddit o sumá karma participando antes.',
    'Los límites de publicación y los tiempos entre post los pone Reddit (cada subreddit además tiene sus reglas propias): respetalos o la cuenta puede quedar bloqueada.',
  ],
};

const TWITCH_TUTORIAL: CredentialTutorial = {
  id: 'twitch',
  platform: 'Twitch',
  summary: 'La integración de Twitch publica el estado del stream y clips con la API de Helix. Se registra una app en la consola de desarrolladores de Twitch.',
  officialUrl: 'https://dev.twitch.tv/console',
  officialLabel: 'Consola de desarrolladores de Twitch',
  envVars: ['TWITCH_CLIENT_ID', 'TWITCH_CLIENT_SECRET', 'TWITCH_REDIRECT_URI'],
  docPath: 'docs/guides/TWITCH.md',
  steps: [
    {
      title: 'PASO 1 — Activá la verificación en dos pasos (2FA) en tu cuenta',
      detail: 'Twitch NO deja registrar aplicaciones si tu cuenta no tiene doble factor activo. En <a href="https://www.twitch.tv" target="_blank" rel="noopener noreferrer">twitch.tv</a> con tu sesión iniciada: tocá tu avatar (arriba a la derecha) → <strong>Settings</strong> (Configuración) → pestaña <strong>Security and Privacy</strong> (Seguridad y privacidad) → <strong>Set Up Two-Factor Authentication</strong> y seguí los pasos con el celular. Cuando termine, volvé a la consola del paso 2 (si estaba abierta, recargala con F5).',
    },
    {
      title: 'PASO 2 — Entrá a la consola de desarrolladores',
      detail: 'Abrí <a href="https://dev.twitch.tv/console" target="_blank" rel="noopener noreferrer">dev.twitch.tv/console</a> e iniciá sesión con tu cuenta de Twitch (la misma del paso 1). Vas a ver el Dashboard con una pestaña <strong>Applications</strong>: tocá el botón <strong>Register Your Application</strong>.',
    },
    {
      title: 'PASO 3 — Completá el formulario de la app',
      detail: 'Completá: <strong>Name</strong> → escribí <strong>mimarca</strong> (si te dice que el nombre está en uso, agregale algo, por ejemplo mimarca-panel); <strong>OAuth Redirect URL</strong> → tocá <strong>Add</strong> y pegá la dirección EXACTA que muestra este asistente; <strong>Category</strong> → elegí <strong>Application Integration</strong> en el desplegable; <strong>Client Type</strong> → dejá <strong>Confidential</strong>. Terminá tocando el botón <strong>Create</strong>.',
    },
    {
      title: 'PASO 4 — Copiá el Client ID y generá el Client Secret',
      detail: 'Vas a volver al listado de Applications, donde aparece «mimarca»: tocá <strong>Manage</strong>. En esa pantalla el <strong>Client ID</strong> está visible de entrada: copialo y pegalo en su campo del asistente. El <strong>Client Secret</strong> en cambio todavía no existe: tocá el botón <strong>New Secret</strong>, confirmá, y te muestra el secret una sola vez: copialo al instante y pegalo en el campo «Client Secret» del asistente.',
      pasteTo: 'Client Secret',
    },
    {
      title: 'PASO 5 — Autorizá con tu cuenta de Twitch',
      detail: 'Volvé al panel y tocá <strong>Conectar</strong>: se abre Twitch pidiendo permisos para la app «mimarca». Tocá <strong>Authorize</strong>. Al volver al asistente, los tokens quedan guardados y el panel ya puede leer el estado de tu canal.',
    },
    {
      title: 'PASO 6 — Elegí el canal y probá',
      detail: 'Escribí tu nombre de canal (el de la URL de tu perfil, por ejemplo <strong>mimarca</strong>) en el campo «Canal» y tocá <strong>Probar conexión</strong>: el asistente lee la API de Twitch y te muestra los datos del canal si todo salió bien.',
    },
  ],
  pitfalls: [
    'Si al entrar a dev.twitch.tv/console te aparece un aviso pidiendo activar 2FA, es el paso 1 pendiente: sin doble factor Twitch no muestra «Register Your Application».',
    'El Client Secret se muestra completo SOLO al generarlo con «New Secret»: si no lo copiaste, tocá «New Secret» de nuevo (el secret viejo deja de funcionar en el momento en que generás uno nuevo).',
    'El Redirect URL tiene que coincidir carácter por carácter con el registrado, incluido el https y las mayúsculas; un error acá se ve como «Redirect URL mismatch» al conectar.',
    'Si creaste la app pero «Conectar» da error de client type, revisá que el Client Type sea <strong>Confidential</strong> (Edit → Client Type → Guardar cambios).',
  ],
};

// CW-127: usage guides (not credential guides) for the internal wizards that
// configure panel features without external credentials. Same collapsible
// panel, but with panelTitle "Cómo usar esta configuración" and envVars: [].
const BRAND_TUTORIAL: CredentialTutorial = {
  id: 'brand',
  platform: 'Configuración de marca',
  panelTitle: 'Cómo usar esta configuración',
  summary: 'Acá definís la identidad visual de tu marca: logo, favicon, paleta de colores y textos. Estos valores se aplican en el panel, los emails, las imágenes generadas y los sitios que publiques.',
  officialUrl: '',
  officialLabel: '',
  envVars: [],
  docPath: 'docs/guides/BRAND_SETUP.md',
  steps: [
    {
      title: 'PASO 1 — Entrá a la pantalla Marca',
      detail: 'Desde el menú lateral del panel, abrí el grupo <strong>Configurar</strong> y tocá <strong>Marca</strong> (o entrá directo a la dirección <strong>/admin/brand</strong> de tu panel). Vas a ver todos los campos de identidad de tu empresa en un solo formulario.',
    },
    {
      title: 'PASO 2 — Completá nombre, slogan y datos',
      detail: 'En <strong>Nombre de la empresa</strong> escribí el nombre legal o comercial. En <strong>Slogan</strong>, una frase corta de marca (puede quedar vacío). En <strong>Datos de empresa</strong> pegá lo que la IA tiene que saber para escribir por vos: qué hacés, a quién le hablás, tono, dirección, teléfono. Mientras más concreto, mejor contenido genera.',
    },
    {
      title: 'PASO 3 — Cargá el logo y el favicon',
      detail: 'Subí tu logo a la carpeta pública del panel (o pedile a quien te administra el servidor que lo suba) y en <strong>Ruta del logo</strong> escribí la ruta pública, por ejemplo <strong>/static/brand/logo.svg</strong>. Usá SVG o PNG con fondo transparente. En <strong>Ruta del favicon</strong> poné el ícono de la pestaña del navegador (cuadrado, mínimo 32×32 px). Si todavía no tenés archivos, dejá los valores que vienen y volvé después: nada se rompe.',
    },
    {
      title: 'PASO 4 — Elegí los colores con los selectores',
      detail: 'Cada campo de color tiene un selector visual: tocá el cuadradito de color y elegí de la paleta, o pegá el código (por ejemplo <strong>#0ea5e9</strong>). <strong>Color primario</strong>: botones y elementos principales. <strong>Color secundario</strong>: fondos y tarjetas. <strong>Color de acento</strong>: llamadas a la acción. <strong>Color de texto</strong> y <strong>Color apagado</strong>: letras principales y secundarias. Elegí colores que contrasten entre sí para que todo se lea bien.',
    },
    {
      title: 'PASO 5 — Revisá cómo queda el email y guardá',
      detail: 'Antes de guardar, tocá <strong>Vista previa de email</strong> (se abre en una pestaña nueva) para ver cómo queda tu marca en los emails que manda el panel, y <strong>Enviar email de prueba</strong> para recibir uno en tu casilla. Cuando te guste cómo queda, bajá hasta el final del formulario y tocá <strong>Guardar cambios</strong>.',
    },
  ],
  pitfalls: [
    'Si el logo tiene fondo blanco, sobre fondos oscuros del panel se ve como un rectángulo blanco: usá PNG/SVG con fondo transparente.',
    'Si elegís un color de texto parecido al color secundario (fondo), todo queda ilegible; la vista previa de email del paso 5 te delata esto antes de guardar.',
    'Los cambios de marca no se aplican a los contenidos ya generados: afectan lo que se genere y se envíe de ahora en adelante.',
    'Si escribís la ruta del logo a mano y la imagen no existe, vas a ver un ícono roto en lugar del logo: verificá que el archivo esté subido y que la ruta empiece con /.',
  ],
};

const TEMPLATES_TUTORIAL: CredentialTutorial = {
  id: 'templates',
  platform: 'Biblioteca de plantillas',
  panelTitle: 'Cómo usar esta configuración',
  summary: 'Las plantillas son prompts reutilizables que aceleran la creación de contenido: traen la estructura lista y solo completás variables como {brand} o {topic}.',
  officialUrl: '',
  officialLabel: '',
  envVars: [],
  docPath: 'docs/guides/CONTENT_TEMPLATES.md',
  steps: [
    {
      title: 'PASO 1 — Entrá a Generar contenido',
      detail: 'Desde el menú lateral del panel, entrá a la sección de generación de contenido (<strong>Generar</strong>, dirección <strong>/admin/generate</strong>). Este es el formulario desde el que vas a crear posts, artículos y piezas para tus redes.',
    },
    {
      title: 'PASO 2 — Elegí una plantilla con el botón «Elegir plantilla»',
      detail: 'Arriba del formulario está la sección <strong>Plantillas de contenido</strong>: tocá el botón <strong>Elegir plantilla</strong>. Se abre el <strong>Selector de plantillas</strong>: escribí en el campo <strong>Buscar plantilla...</strong> lo que necesitás (por ejemplo «Instagram» o «blog»), tocá la plantilla que te sirva y el formulario se rellena solo con esa estructura. Todo lo que se rellena queda editable: es un punto de partida, no una trampa.',
    },
    {
      title: 'PASO 3 — Completá las variables con datos concretos',
      detail: 'Las plantillas usan variables entre llaves, como <strong>{brand}</strong> (tu marca) o <strong>{topic}</strong> (el tema del post). Reemplazalas con valores concretos: escribí el tema con detalle («cómo elegir router para una oficina de 10 personas» rinde mucho mejor que «routers»). Si dejás una variable vacía, ese contenido sale genérico y medio flojo.',
    },
    {
      title: 'PASO 4 — Mirá el prompt y generá',
      detail: 'Antes de apretar generar, leé el prompt resultante que arma el panel con la plantilla: es tu oportunidad de corregir el tono o agregar un dato que la plantilla no sabe. Cuando esté bien, tocá el botón de generar y esperá a que la IA termine.',
    },
    {
      title: 'PASO 5 — Creá o ajustá tus propias plantillas',
      detail: 'Entrá a <strong>/admin/content-templates</strong> (desde el menú: Biblioteca de plantillas). Ahí ves todas las plantillas, cada una con botones <strong>Test</strong> (probarla sin generar nada real), <strong>Editar</strong>, <strong>Clonar</strong> (duplicarla para hacer una variante sin tocar la original) y <strong>Eliminar</strong>. Para crear una de cero, tocá <strong>Nueva plantilla</strong> arriba a la derecha, ponle un nombre que la identifique (por ejemplo «Post LinkedIn — caso de éxito») y escribí la estructura en el cuerpo.',
    },
    {
      title: 'PASO 6 — Si borraste las iniciales, regeneralas',
      detail: 'El panel trae un juego de plantillas iniciales listas para usar. Si en algún momento las borraste, este asistente tiene un paso para <strong>regenerarlas</strong>: avanzá al paso siguiente y activá esa opción. OJO: si creaste plantillas con el mismo nombre, se pisan (te avisa en los problemas típicos de abajo).',
    },
  ],
  pitfalls: [
    'Las variables se escriben entre llaves exactas: <strong>{brand}</strong>, <strong>{topic}</strong>. Si cambiás los nombres, usás paréntesis o las escribís con tilde, el panel no las reemplaza y aparecen literal en el texto generado.',
    'Regenerar las plantillas iniciales pisa las que tengas con el mismo nombre: antes de regenerar, fijate en /admin/content-templates si tenés alguna propia con esos nombres.',
    'Si tocás «Elegir plantilla» y el formulario ya tenía texto escrito, ese texto se reemplaza: copiá antes lo que querías conservar.',
    'Una plantilla con el tema muy abierto produce contenido genérico: dedicale 30 segundos a escribir el {topic} bien detallado y notás la diferencia.',
  ],
};

const MODULES_TUTORIAL: CredentialTutorial = {
  id: 'modules',
  platform: 'Módulos y funciones',
  panelTitle: 'Cómo usar esta configuración',
  summary: 'Los módulos son las funciones del sistema (publicación, analítica, ads y más). Acá elegís un punto de partida según el tamaño de tu equipo y tu objetivo; después podés prender o apagar cada función individual.',
  officialUrl: '',
  officialLabel: '',
  envVars: [],
  docPath: 'docs/guides/MODULOS.md',
  steps: [
    {
      title: 'PASO 1 — Contanos el tamaño de tu equipo',
      detail: 'Este asistente te hace dos preguntas rápidas para sugerirte un punto de partida. En la primera, tocá la opción que describe tu realidad: persona sola, PyME, equipo de marketing o agencia. No te compromete a nada: solo la usa para proponerte un nivel de funciones.',
    },
    {
      title: 'PASO 2 — Elegí tu objetivo principal',
      detail: 'En la segunda pregunta, marcá QUÉ querés lograr primero con el panel (por ejemplo, publicar en redes, o medir resultados). Regla de oro: mientras menos funciones activas arranques, más simple te va a resultar el panel al principio.',
    },
    {
      title: 'PASO 3 — Revisá el preset que te sugiere y confirmalo',
      detail: 'Según tus respuestas, el asistente te propone un nivel: <strong>Esencial</strong>, <strong>Estándar</strong> o <strong>Avanzado</strong>. Tocalo para ver qué funciones incluye cada uno. Si dudás, elegí <strong>Esencial</strong>: prender funciones después es un toque, aprender un panel saturado de opciones cuesta mucho más.',
    },
    {
      title: 'PASO 4 — Terminá el asistente',
      detail: 'Confirmá el preset y finalizá el asistente. Las funciones elegidas quedan activas de inmediato para todos los usuarios del panel.',
    },
    {
      title: 'PASO 5 — Ajustá funciones individuales cuando quieras',
      detail: 'El preset no es definitivo: desde el menú lateral, abrí <strong>Configurar → Módulos</strong> (dirección <strong>/admin/modules</strong>). Ahí ves todas las funciones del panel con un buscador arriba y una palanquita (toggle) en cada una: la movés y la función se prende o se apaga en el momento, sin reiniciar nada.',
    },
  ],
  pitfalls: [
    'Apagar un módulo NO borra sus datos: los posts, métricas y configuraciones quedan guardados por si lo volvés a encender.',
    'Si apagás un módulo y al día siguiente falta una sección del menú, no se rompió nada: volvé a Configurar → Módulos y prendelo de nuevo.',
    'No todo se puede apagar: el núcleo del panel (usuarios, marca, calendario, ayuda y licencia) siempre queda activo a propósito.',
    'Si tu usuario no ve las palanquitas de Módulos, es porque tu rol no tiene permiso de administrar módulos (es de solo lectura); pedile al dueño del panel que lo ajuste.',
  ],
};

const PROMPTS_TUTORIAL: CredentialTutorial = {
  id: 'prompts',
  platform: 'Prompts maestros',
  panelTitle: 'Cómo usar esta configuración',
  summary: 'Los prompts maestros son las instrucciones base que le dicen a la IA cómo escribir para tu marca: personalidad, tono, formato y límites. Se usan en toda la generación de contenido, imágenes, video y audio.',
  officialUrl: '',
  officialLabel: '',
  envVars: [],
  docPath: 'docs/guides/MASTER_PROMPT.md',
  steps: [
    {
      title: 'PASO 1 — Entrá a Prompts maestros',
      detail: 'Desde el menú lateral, abrí <strong>Configurar → Prompts</strong> (dirección <strong>/admin/prompts</strong>). Vas a ver la lista de las instrucciones base que le dicen a la IA cómo escribir para tu marca.',
    },
    {
      title: 'PASO 2 — Elegí qué prompt querés ajustar',
      detail: 'Tocá el que quieras editar. Los seis que existen: <strong>system_master</strong> (personalidad general de la marca), <strong>community_master</strong> (contenido para redes sociales), <strong>image_master</strong> (cómo deben ser las imágenes generadas), <strong>image_edit_master</strong> (cómo editar imágenes existentes), <strong>video_master</strong> (videos) y <strong>audio_master</strong> (voces y música). Cada uno controla solo su parte: si el problema es el texto de los posts, tocá community_master.',
    },
    {
      title: 'PASO 3 — Usá las variables que ya conocen tus datos',
      detail: 'Dentro del texto no hace falta que escribas el nombre de tu empresa a mano: usá variables de doble llave como <strong>{{company_name}}</strong>, <strong>{{brand_voice}}</strong> o <strong>{{target_audience}}</strong>, y el panel las reemplaza automáticamente con tus datos de Marca. Junto a cada campo hay una referencia con todas las variables disponibles: copiala desde ahí para no equivocarte de nombre.',
    },
    {
      title: 'PASO 4 — Escribí tono, formato y límites concretos',
      detail: 'En el cuerpo del prompt decile a la IA, con palabras simples: cómo querés que hable la marca (formal, cercano, técnico), el formato habitual (largo corto, listas, con o sin hashtags) y las prohibiciones (por ejemplo «no usar jerga técnica», «nunca prometer plazos», «máximo 280 caracteres»). A más concreto y con ejemplos propios, mejor resultado.',
    },
    {
      title: 'PASO 5 — Guardá y probá con una generación real',
      detail: 'Tocá <strong>Guardar</strong> (vas a ver el aviso «Prompt guardado»). Después andá a <strong>Generar</strong> (/admin/generate), creá una pieza de prueba y mirá el resultado: si todavía no suena a tu marca, volvé a este paso y ajustá el texto. Con 2 o 3 vueltas de ajuste el contenido queda bien alineado.',
    },
    {
      title: 'PASO 6 — Saltá los que no uses todavía',
      detail: 'No hace falta rellenar los seis ahora: los que no apliquen dejalos con su valor por defecto y editá solo cuando los necesites. Siempre volvés a esta misma pantalla desde Configurar → Prompts.',
    },
  ],
  pitfalls: [
    'Un prompt muy genérico («escribí bien y profesional») da contenido genérico: incluí ejemplos concretos de tu marca, tu audiencia y frases que sí o sí usarías (y las que jamás usarías).',
    'Los cambios aplican al contenido NUEVO que se genere: las piezas ya creadas quedan como estaban; regeneralas si querés el nuevo tono.',
    'Si escribís una variable con un solo par de llaves {company_name} o con otro nombre, no se reemplaza: las variables son de doble llave y con los nombres exactos de la referencia.',
    'Si el resultado suena raro después de un cambio, revertí el texto del prompt al anterior y guardá de nuevo: no hay «deshacer» automático, pero nada más toca estos textos.',
  ],
};

const AI_WRITERS_MANUAL_TUTORIAL: CredentialTutorial = {
  id: 'ai-writers-manual',
  platform: 'Conectores manuales (GrowthBar, ParagraphAI, Anyword)',
  panelTitle: 'Cómo usar esta configuración',
  summary: 'GrowthBar, ParagraphAI y Anyword no tienen API pública usable, así que funcionan en modo manual: el panel te da un prompt empaquetado, lo pegás en la herramienta externa y volvés a pegar el resultado acá. Nada se envía ni se automatiza.',
  officialUrl: '',
  officialLabel: '',
  envVars: [],
  docPath: 'docs/guides/CONTENT_PROVIDERS.md',
  steps: [
    {
      title: 'PASO 1 — Marcá el conector que uses',
      detail: 'GrowthBar, ParagraphAI y Anyword no tienen una API que el panel pueda usar directamente, así que funcionan en modo manual. En este asistente, marcá la casilla de la herramienta que tengas (GrowthBar, ParagraphAI o Anyword): solo se van a mostrar los pasos de las que activaste.',
    },
    {
      title: 'PASO 2 — Pedile al panel el prompt empaquetado',
      detail: 'Cuando generes contenido con alguno de estos conectores, el panel te arma un prompt completo con el contexto de tu marca (qué hacés, tu tono, tu pedido concreto). Aparece en pantalla con un botón de <strong>copiar</strong>: tocálo y queda en tu portapapeles.',
    },
    {
      title: 'PASO 3 — Pegalo en la herramienta externa',
      detail: 'Abrí la herramienta con tu propia cuenta: <strong>GrowthBar</strong> (la extensión de Chrome o su app web), <strong>ParagraphAI</strong> o <strong>Anyword</strong>. Pegá el prompt que copiaste en su editor y generá el texto como hacés siempre. Nada se envía de tu cuenta a esta herramienta por parte del panel: la generación la hacés vos, de forma independiente.',
    },
    {
      title: 'PASO 4 — Volvé y pegá el resultado acá',
      detail: 'Copiá el texto que generó la herramienta externa, volvé al panel y pegalo en el campo de resultado de este flujo. Al confirmar, el texto entra como <strong>borrador</strong> para tu revisión (nada se publica solo, nunca).',
    },
    {
      title: 'PASO 5 — Revisá y editá antes de publicar',
      detail: 'Abrí el borrador como cualquier otro: corregí, ajustale el tono y verificá los datos. La herramienta externa no conoce tu marca al detalle y puede inventar cifras o promesas: el toque final y la aprobación los das vos, siempre.',
    },
  ],
  pitfalls: [
    'Nada se automatiza: si generaste el texto en la herramienta externa pero no volviste a pegarlo en el panel, el panel no recibe nada y no hay borrador.',
    'Revisá siempre el texto pegado: estas herramientas pueden inventar datos de tu empresa; verificá cifras, nombres de productos y promesas antes de aprobar.',
    'El prompt empaquetado incluye tu contexto de marca actual: si cambiaste los prompts maestros o los datos de Marca, pedí el prompt de nuevo en vez de reutilizar uno viejo.',
    'Si el botón de copiar no hace nada, es una limitación del navegador: seleccioná el texto del prompt con el mouse, copialo con Ctrl+C y pegalo a mano.',
  ],
};

// CW-129: usage guide for the client-onboarding wizard itself ("First Run").
// Explains how to complete the minimal setup and which extras are opt-in.
const ONBOARDING_TUTORIAL: CredentialTutorial = {
  id: 'onboarding',
  platform: 'Alta de cliente (First Run)',
  panelTitle: 'Cómo usar este asistente',
  summary: 'Este asistente da de alta un cliente en todo el sistema de una vez. Con los 4 datos del paso 1 alcanza para que el sistema quede funcionando; los extras (redes, ads, email, CRM) se activan solo si los necesitás.',
  officialUrl: '',
  officialLabel: '',
  envVars: [],
  docPath: 'docs/guides/ONBOARDING_WIZARD.md',
  steps: [
    {
      title: 'PASO 1 — Completá los 4 datos básicos',
      detail: 'En el primer paso del asistente completá los cuatro campos: <strong>Nombre del cliente</strong> (el nombre comercial, por ejemplo «Acme SA»), <strong>Identificador del tenant (slug)</strong> (un nombre corto en minúsculas, sin espacios ni tildes, por ejemplo <strong>acme-sa</strong>: es el identificador interno del cliente y conviene no cambiarlo después), <strong>Plan contratado</strong> (elegí del desplegable: <strong>Starter — para arrancar</strong> o <strong>Pro — para crecer</strong>) y <strong>Email del administrador</strong> (la casilla de la persona que va a manejar este cliente). Con estos 4 datos el sistema ya queda operativo: todo lo demás tiene valores sanos por defecto.',
    },
    {
      title: 'PASO 2 — Dejá que los pasos de aprovisionamiento corran solos',
      detail: 'Tocá <strong>Siguiente</strong>: el asistente crea el cliente en cada sistema (Reteia, Odoo y SgChat) y te muestra el estado real de cada uno con su tilde o su aviso. Estos pasos no piden que hagas nada: miralos avanzar. Si alguno falla, NO se aborta nada: queda marcado como pendiente y se puede reintentar después sin duplicar nada.',
    },
    {
      title: 'PASO 3 — Activá extras solo si los necesitás ahora',
      detail: 'En el paso <strong>Extras</strong> vas a ver cuatro casillas apagadas por defecto: <strong>Redes sociales</strong>, <strong>Publicidad (Ads)</strong>, <strong>Email</strong> y <strong>CRM</strong>. Marcá solo las que vayas a usar: cada una tiene su propio botón para configurarla (por ejemplo <strong>Configurar redes</strong>, que abre el asistente de Facebook, o <strong>Configurar ads</strong>). Si no las marcás, no pasa nada: quedan disponibles para después y nada se conecta ni se publica solo.',
    },
    {
      title: 'PASO 4 — Revisá el resumen final y terminá',
      detail: 'El último paso te muestra exactamente qué quedó activo y qué quedó pendiente, con un botón directo a cada asistente extra por si querés seguir ahora. Antes de terminar podés volver atrás con <strong>Atrás</strong>: los datos que ya cargaste no se pierden. Cuando el resumen te cierre, tocá <strong>Finalizar</strong>.',
    },
  ],
  pitfalls: [
    'El identificador (slug) es único y en la práctica no se cambia más: si el cliente ya existe, el asistente NO crea uno duplicado, sino que continúa donde quedó.',
    'Ningún extra queda activo «de regalo»: si el cliente necesita redes o ads, marcá la casilla en el paso Extras o abrí ese asistente después; hasta entonces no pasa nada.',
    'Si un sistema (Odoo, SgChat) quedó en estado pendiente por un fallo de red, no cargues el cliente de nuevo: usá el botón de reintentar del resumen; el alta continúa sin duplicar.',
    'El email del administrador recibe las credenciales y avisos del cliente: si lo escribís mal, el cliente queda creado igual, pero corregilo antes de entregar el acceso.',
  ],
};

// CW-138 (H5): usage guide for the agentic home wizard. Internal feature (no
// external credentials): explains what the module does and how activation,
// the chat and the morning brief fit together.
const HOME_AGENTICO_TUTORIAL: CredentialTutorial = {
  id: 'home-agentico',
  platform: 'Home agéntico',
  panelTitle: 'Cómo funciona el home agéntico',
  summary: 'El home agéntico convierte la portada del panel en un centro de comando: tarjetas con el estado de tus cuentas, un chat que responde con tus datos reales y un brief proactivo de cada mañana. Todo opt-in: sin activar, la portada queda exactamente igual.',
  // Función interna: no hay portal externo que linkear.
  officialUrl: '',
  officialLabel: '',
  envVars: [],
  docPath: 'docs/guides/HOME_AGENTICO.md',
  steps: [
    {
      title: 'PASO 1 — Activá el módulo con la casilla de este asistente',
      detail: 'El home agéntico viene <strong>apagado</strong> por defecto: mientras no lo actives, la portada del panel queda exactamente igual que siempre. En este asistente, marcá la casilla de activación y finalizá los pasos. Solo cambia la portada (<strong>/admin/home</strong>): aparecen las tarjetas de estado y el chat. Si en algún momento lo desmarcás, la portada vuelve a ser la de siempre, sin perder nada.',
    },
    {
      title: 'PASO 2 — Conectá cuentas para darle contexto',
      detail: 'El home agéntico lee el estado de lo que YA tenés conectado al panel: redes sociales, calendario, inbox y CRM. Cuantas más cuentas activas tengas, más tarjetas ves y mejores respuestas da el chat. Conectalas desde <strong>/admin/wizards</strong> (el menú del panel: <strong>Asistentes</strong>), donde hay un asistente por cada red. Si recién empezás, conectá al menos una red y el calendario.',
    },
    {
      title: 'PASO 3 — Usá las tarjetas y el chat de la portada',
      detail: 'Entrá a <strong>/admin/home</strong> (el ítem <strong>Inicio</strong> del menú lateral). Arriba vas a ver las tarjetas con el estado de tus cuentas (pendientes, publicaciones de hoy, novedades del inbox). Abajo está el chat: escribile en palabras normales, como le hablarías a una persona («¿qué tengo publicado hoy?», «¿me resumís los mensajes nuevos?»). El asistente ejecuta herramientas de SOLO LECTURA con tus datos reales. Cuando quiere hacer algo que escribe (crear un borrador, responder un mensaje), te lo <strong>propone</strong> y vos lo aprobás o no: el chat nunca publica ni envía nada solo.',
    },
    {
      title: 'PASO 4 — Aprovechá el brief de cada mañana',
      detail: 'El home agéntico prepara solo un <strong>brief matinal</strong>: un resumen del día (qué se publica, qué pendientes hay, qué entró de noche) a la hora que elijas. Se calcula con reglas fijas sobre tus datos, sin improvisar nada. Si querés regenerarlo a mano en cualquier momento, en la portada está el botón <strong>Regenerar brief</strong> y se recalcula al instante.',
    },
  ],
  pitfalls: [
    'Si el chat responde «no encuentro datos» o da respuestas pobres, no es un error: es que todavía no hay cuentas conectadas que leer; conectá redes o calendario (paso 2) y mejora solo.',
    'Toda acción que escriba algo (borradores, respuestas, publicaciones) siempre aparece como propuesta para que la apruebe una persona: si esperás que publique solo, no va a pasar — es a propósito.',
    'Si la portada no cambió después de activar, recargá la página con F5; si sigue igual, fijate que la casilla haya quedado marcada al finalizar el asistente.',
    'El chat tiene un límite de consultas por hora para proteger la cuenta de IA: si te pide que esperes, esperá unos minutos y volvé a escribir; las tarjetas y el brief siguen funcionando igual.',
  ],
};

export const SERVICE_TUTORIALS: Record<string, CredentialTutorial> = {
  slack: SLACK_TUTORIAL,
  wordpress: WORDPRESS_TUTORIAL,
  writesonic: WRITESONIC_TUTORIAL,
  copyai: COPYAI_TUTORIAL,
  rytr: RYTR_TUTORIAL,
  simplified: SIMPLIFIED_TUTORIAL,
  byok: BYOK_TUTORIAL,
  llm: LLM_TUTORIAL,
  mcp: MCP_TUTORIAL,
  'odoo-mcp': ODOO_MCP_TUTORIAL,
  'automation-webhooks': AUTOMATION_WEBHOOKS_TUTORIAL,
  'ads-oauth': ADS_OAUTH_TUTORIAL,
  'email-smtp': EMAIL_SMTP_TUTORIAL,
  // Canal 2 (campañas/marketing): va embebido en el wizard email-channel.
  'email-campaigns': EMAIL_CAMPAIGNS_TUTORIAL,
  // CW-126 ext: guía para la rama «Otro CRM» del wizard crm-connectors.
  'crm-generic': CRM_GENERIC_TUTORIAL,
  languagetool: LANGUAGETOOL_TUTORIAL,
  seo: SEO_TUTORIAL,
  research: RESEARCH_TUTORIAL,
  copyleaks: COPYLEAKS_TUTORIAL,
  'search-verification': SEARCH_VERIFICATION_TUTORIAL,
  bluesky: BLUESKY_TUTORIAL,
  mastodon: MASTODON_TUTORIAL,
  telegram: TELEGRAM_TUTORIAL,
  reddit: REDDIT_TUTORIAL,
  twitch: TWITCH_TUTORIAL,
  brand: BRAND_TUTORIAL,
  templates: TEMPLATES_TUTORIAL,
  modules: MODULES_TUTORIAL,
  prompts: PROMPTS_TUTORIAL,
  'ai-writers-manual': AI_WRITERS_MANUAL_TUTORIAL,
  // CW-129: the client-onboarding wizard itself embeds its own usage guide.
  onboarding: ONBOARDING_TUTORIAL,
  // CW-138 (H5): agentic home activation wizard embeds its usage guide
  // (also in the opt-in step of the general first-run wizard).
  'home-agentico': HOME_AGENTICO_TUTORIAL,
};

export function serviceTutorialPanel(id: string): string {
  const t = SERVICE_TUTORIALS[id];
  if (!t) return '';
  return renderTutorialPanel(t);
}
