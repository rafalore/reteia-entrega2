/**
 * credential-tutorials.ts - Single source of truth for OAuth credential setup
 * tutorials embedded in the connection wizards.
 *
 * Every platform connection wizard renders its "¿Cómo consigo estas
 * credenciales?" panel from the tutorial objects defined here, so the UI text,
 * the wizard fields referenced ("pegalo en el campo X") and the drift tests all
 * read the same data. The full version of each tutorial lives in the matching
 * guide under panel/docs/guides/ (see `docPath`); keep both consistent.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { escapeHtml } from '../views';
import { tutorialShotImg } from './tutorial-shots';

/**
 * CredentialTutorialStep - One numbered step of a setup tutorial.
 *
 * `detail` is Spanish tuto text shown to non-technical users and may contain
 * safe inline HTML (links). `copy` is the exact value to copy and `pasteTo`
 * the wizard field label where it goes; both are optional for purely
 * informational steps.
 */
export interface CredentialTutorialStep {
  title: string;
  detail: string;
  copy?: string;
  pasteTo?: string;
}

/**
 * CredentialTutorial - Complete setup guide for one platform.
 *
 * `envVars` lists the exact names used in panel/.env.example so the drift test
 * can assert they still exist. Platforms configured only through the wizard UI
 * (HubSpot, Salesforce) leave it empty and name wizard fields in `pasteTo`.
 */
export interface CredentialTutorial {
  id: string;
  platform: string;
  summary: string;
  officialUrl: string;
  officialLabel: string;
  /**
   * Optional title for the collapsible panel summary. Defaults to the
   * credential question; internal "usage guide" tutorials (CW-127) set their
   * own wording because they explain a section of the panel, not a portal.
   */
  panelTitle?: string;
  /** Path (relative to panel/) of the full guide in the docs vault. */
  docPath: string;
  /** Exact variable names as they appear in panel/.env.example. */
  envVars: string[];
  steps: CredentialTutorialStep[];
  pitfalls: string[];
}

export const CREDENTIAL_TUTORIALS: Record<string, CredentialTutorial> = {
  meta: {
    id: 'meta',
    platform: 'Meta (Facebook e Instagram)',
    summary: 'Una sola app en Meta for Developers te sirve para Facebook, Instagram y Threads: de ahí salen el App ID y el App Secret que pide el wizard. OJO: todo el portal está en inglés y usamos los textos exactos de los botones.',
    officialUrl: 'https://developers.facebook.com/apps/',
    officialLabel: 'Meta for Developers',
    docPath: 'docs/guides/FACEBOOK_SETUP.md',
    envVars: [
      'FACEBOOK_APP_ID', 'FACEBOOK_APP_SECRET', 'FACEBOOK_REDIRECT_URI', 'FACEBOOK_SCOPE',
      'INSTAGRAM_APP_ID', 'INSTAGRAM_APP_SECRET', 'INSTAGRAM_REDIRECT_URI', 'INSTAGRAM_SCOPE',
    ],
    steps: [
      {
        title: 'PASO 1 — Entrá a Meta for Developers',
        detail: 'Abrí <a href="https://developers.facebook.com/apps/" target="_blank" rel="noopener noreferrer">developers.facebook.com/apps</a> e iniciá sesión con tu cuenta de Facebook (la común, de persona). OJO: todo el portal está en inglés y usamos los textos exactos de los botones para que no te pierdas.',
      },
      {
        title: 'PASO 2 — Creá la app',
        detail: 'Tocá el botón <strong>Create app</strong> (Crear app), arriba a la derecha. Si te pide elegir un tipo de app, elegí <strong>Business</strong> (Negocio). En la pantalla de casos de uso, tocá el caso <strong>Authenticate and request data from users with Facebook Login</strong> (Autenticar y pedir datos con Facebook Login) → <strong>Next</strong>. Escribí el <strong>App name</strong> (nombre que quieras, ej: Reteia) y tu email en <strong>Contact email</strong>. Tocá <strong>Create app</strong>. Si te aparece un chequeo de seguridad, completalo. La primera vez, Meta puede pedirte registrarte como desarrollador: es gratuito, seguí el formulario con tus datos reales.',
      },
      {
        title: 'PASO 3 — Anotá el App ID y el App Secret',
        detail: 'Quedaste dentro del panel de tu app. En el menú de la izquierda tocá <strong>App settings → Basic</strong> (Configuración → Básica). Arriba de todo ves el <strong>App ID</strong> (un número largo, se ve directo). El <strong>App secret</strong> está oculto: tocá <strong>Show</strong> (Mostrar) a la derecha y escribí tu contraseña de Facebook si te la pide. Copiá los dos y guardalos en un lugar seguro: los vas a pegar en el wizard.',
        copy: 'App ID y App Secret',
        pasteTo: 'App ID / App Secret (wizard Conectar Facebook o Conectar Instagram)',
      },
      {
        title: 'PASO 4 — Agregá los productos que vas a usar',
        detail: 'Volvé al menú de la izquierda. Para Instagram: tocá <strong>Add product</strong> (Añadir producto), buscá <strong>Instagram</strong> y tocá <strong>Set up</strong> en <strong>Instagram Graph API</strong>. Para Threads: lo mismo con <strong>Threads API</strong>. Si tu app ya los tiene, aparecen listados en <strong>Products</strong> y no hace falta tocar nada. Sin estos productos la app no puede pedir los permisos de publicación.',
      },
      {
        title: 'PASO 5 — Registrá la URL de callback de Facebook',
        detail: 'En el menú de la izquierda tocá <strong>Use cases</strong> (Casos de uso) → <strong>Facebook Login</strong> → <strong>Customize</strong> (Personalizar) (en apps viejas puede decir <strong>Settings</strong>). En el campo <strong>Valid OAuth Redirect URIs</strong> (URI de redireccionamiento de OAuth válidos) pegá la URL exacta del recuadro azul de arriba en el wizard: <code>{PANEL_URL}/admin/facebook/callback</code>. OJO: tiene que quedar idéntica, sin espacios ni barra de más. Al final tocá <strong>Save changes</strong> (Guardar cambios).',
      },
      {
        title: 'PASO 6 — Registrá la URL de callback de Instagram y Threads',
        detail: 'En el MISMO lugar del paso anterior (<strong>Use cases → Facebook Login → Customize</strong>), Instagram y Threads usan el mismo producto Facebook Login: agregá también <code>{PANEL_URL}/admin/instagram/callback</code> y, si usás Threads, <code>{PANEL_URL}/admin/threads/callback</code> en <strong>Valid OAuth Redirect URIs</strong>. Tocá <strong>Save changes</strong>. Si te da error, fijate que ninguna URL tenga espacios pegados al final.',
        pasteTo: 'Redirect URI (en la config de la app de Meta)',
      },
      {
        title: 'PASO 7 — Convertí tu Instagram en cuenta profesional y vinculala a tu página',
        detail: 'Desde el CELULAR, abrí la app de Instagram → tocá tu foto de perfil (abajo a la derecha) → <strong>Edit profile</strong> (Editar perfil). Para convertirla en profesional: tocá <strong>Switch to professional account</strong> (o menú ≡ → Settings and activity → Account type and tools → Switch to professional account) y elegí <strong>Business</strong> o <strong>Creator</strong>. Para vincularla: en <strong>Edit profile</strong> tocá <strong>Public business information → Page</strong> (Página) → elegí tu página de Facebook (tenés que ser administrador de esa página). Si no ves tu página, entrá a Facebook y agregá tu usuario como administrador desde la configuración de la página.',
      },
      {
        title: 'PASO 8 — Sacá el ID de cuenta de Instagram',
        detail: 'El wizard pide un <strong>número de ID</strong>, que NO es tu @usuario. Abrí el <a href="https://developers.facebook.com/tools/explorer/" target="_blank" rel="noopener noreferrer">Graph API Explorer</a>: arriba a la derecha, en el desplegable <strong>User or Page</strong>, elegí tu app. Si el campo del token está vacío, tocá <strong>Generate Access Token</strong> (Generar token de acceso) y aceptá los permisos que te propone. En el campo de búsqueda escribí <code>me/accounts</code> y tocá <strong>Submit</strong>. Tocá tu página en el resultado y buscá <code>instagram_business_account</code>: el número de abajo es tu ID de cuenta de Instagram. Copialo.',
        pasteTo: 'ID de cuenta de Instagram (wizard Conectar Instagram)',
      },
    ],
    pitfalls: [
      'Si al crear la app Meta te pide una <strong>cuenta de Meta Business</strong>: es gratis, tocá Create account y seguí el asistente; podés crearla con la misma cuenta de Facebook.',
      'La app arranca en <strong>modo desarrollo (Development)</strong>: solo funciona para los administradores de la app. Para publicar en serio, pasala a <strong>Live</strong> desde el interruptor de arriba a la derecha.',
      'Si al conectar ves «URL de redireccionamiento no válida», es que la URL del PASO 5 o 6 quedó distinta: copiala siempre con el botón Copiar del recuadro azul del wizard.',
      'Los permisos de publicación (<code>pages_manage_posts</code>, <code>instagram_content_publish</code>, etc.) solo se aprueban solos para cuentas administradoras de la app; para cualquier otro usuario Meta exige la <strong>revisión de la app (app review)</strong>, que puede tardar varios días.',
      'El <strong>App secret</strong> se muestra solo después de tocar <strong>Show</strong> y no es lo mismo que el «ID de la app para negocio» ni que los tokens: no lo pegues en chats ni capturas, es la contraseña de tu app.',
    ],
  },

  twitter: {
    id: 'twitter',
    platform: 'X / Twitter',
    summary: 'En el portal de desarrolladores de X creás un proyecto con una app «Production»; de ahí salen el Client ID y el Client Secret que usa el panel con OAuth 2.0. OJO: el portal está en inglés.',
    officialUrl: 'https://developer.x.com/en/portal/projects-and-apps',
    officialLabel: 'X Developer Portal',
    docPath: 'docs/guides/TWITTER_SETUP.md',
    envVars: ['TWITTER_CLIENT_ID', 'TWITTER_CLIENT_SECRET', 'TWITTER_REDIRECT_URI'],
    steps: [
      {
        title: 'PASO 1 — Entrá al X Developer Portal y activá tu cuenta de desarrollador',
        detail: 'Abrí <a href="https://developer.x.com/en/portal/projects-and-apps" target="_blank" rel="noopener noreferrer">developer.x.com/en/portal/projects-and-apps</a> e iniciá sesión con tu cuenta de X. La primera vez, X te pide crear una cuenta de desarrollador: tocá <strong>Sign up</strong> (o <strong>Get started</strong>), elegí el plan <strong>Free</strong> (gratuito) y completá el formulario. OJO: X exige que la cuenta tenga un teléfono verificado para crear proyectos; si te lo reclama, verificalo desde la configuración de tu cuenta de X (Settings → Account → Phone).',
      },
      {
        title: 'PASO 2 — Creá el proyecto y la app',
        detail: 'En la página <strong>Projects & Apps</strong> tocá <strong>Add Project</strong> (arriba a la izquierda). Escribí el <strong>Project name</strong> (ej: Reteia) y tocá <strong>Next</strong>. Cuando te pregunte para qué vas a usar la API, elegí cualquier opción y seguí con <strong>Next</strong>. Cuando te pregunte si querés agregar una app, elegí <strong>Production</strong> (las claves «Production» son las que usa el panel; las «Development» tienen límites más bajos), escribí un <strong>App name</strong> y tocá <strong>Next</strong> hasta terminar. OJO: la pantalla final que te muestra <strong>API Key</strong> y <strong>Bearer Token</strong> NO son las credenciales del panel: es otro protocolo (OAuth 1.0a). No las copies.',
      },
      {
        title: 'PASO 3 — Habilitá OAuth 2.0 con permiso de escritura',
        detail: 'Andá a tu app (menú de arriba → <strong>Projects & Apps</strong> → tu proyecto → tu app) → pestaña <strong>Settings</strong> → sección <strong>User authentication settings</strong> → tocá <strong>Set up</strong>. Ahí: activá el interruptor <strong>OAuth 2.0</strong>; en <strong>App permissions</strong> elegí <strong>Read and write</strong> (si dejás «Read only», el panel NO va a poder publicar); en <strong>Type of App</strong> elegí <strong>Web App</strong>; en <strong>Callback URI / Redirect URL</strong> pegá la URL exacta del recuadro azul de arriba: <code>{PANEL_URL}/admin/twitter/callback</code>; en <strong>Website URL</strong> escribí la dirección de tu sitio (ej: <code>https://tudominio.com</code>). Tocá <strong>Save</strong>.',
        pasteTo: 'Redirect URI (en la app de X)',
      },
      {
        title: 'PASO 4 — Copiá el Client ID y el Client Secret',
        detail: 'Seguí en la pestaña <strong>Settings → User authentication settings</strong>: abajo de todo aparecen <strong>Client ID</strong> y <strong>Client Secret</strong> (oculto: tocá el ícono de ojo o el botón <strong>Copy</strong> para copiarlo sin mostrarlo). El panel usa OAuth 2.0 con PKCE, el método recomendado por X: no tenés que configurar nada extra, el wizard completa el flujo solo.',
        copy: 'Client ID y Client Secret (OAuth 2.0)',
        pasteTo: 'Client ID / Client Secret (wizard Conectar X / Twitter)',
      },
    ],
    pitfalls: [
      'Las claves que X muestra apenas creás la app (<strong>API Key</strong> y <strong>Bearer Token</strong>) sirven para otro protocolo (OAuth 1.0a): el panel usa el <strong>Client ID / Client Secret</strong> OAuth 2.0 del PASO 4.',
      'Sin <strong>Read and write</strong> la conexión se crea pero no puede publicar: es el error más común. Se corrige en Settings → User authentication settings.',
      'Si al conectar X dice <code>redirect_uri</code> mismatch, la Callback URI del PASO 3 no coincide con la del panel: copiala siempre desde el recuadro azul.',
      'El scope <code>offline.access</code> es el que permite que el panel renueve el token solo: si la cuenta «se desconecta sola» cada pocos días, es porque falta ese permiso.',
      'El plan Free de X tiene límites mensuales de publicación y de lectura: si el panel devuelve errores de límite excedido, el motivo es tu plan de X, no la configuración.',
    ],
  },

  tiktok: {
    id: 'tiktok',
    platform: 'TikTok',
    summary: 'Creás una app en TikTok for Developers (en el portal nuevo el botón dice «Connect an app»), le agregás los productos Login Kit y Content Posting API y copiás el Client Key y el Client Secret. OJO: portal en inglés.',
    officialUrl: 'https://developers.tiktok.com/',
    officialLabel: 'TikTok for Developers',
    docPath: 'docs/guides/TIKTOK_SETUP.md',
    envVars: ['TIKTOK_CLIENT_KEY', 'TIKTOK_CLIENT_SECRET', 'TIKTOK_REDIRECT_URI', 'TIKTOK_SCOPE'],
    steps: [
      {
        title: 'PASO 1 — Creá tu cuenta de desarrollador',
        detail: 'Abrí <a href="https://developers.tiktok.com/" target="_blank" rel="noopener noreferrer">developers.tiktok.com</a> y tocá <strong>Log in</strong> / <strong>Sign up</strong>. Creala con tu EMAIL (tu cuenta común de TikTok no alcanza): te va a llegar un correo para verificarlo, y puede tardar unos minutos en llegar. Completá tus datos cuando el portal te los pida.',
      },
      {
        title: 'PASO 2 — Creá la app',
        detail: 'Tocá el ícono de tu perfil (arriba a la derecha) → <strong>Manage apps</strong> (Gestionar apps) → tocá el botón <strong>Connect an app</strong> (Conectar una app; en el portal viejo decía «Create an app»). Si te pide <strong>Select the app owner</strong>, elegí tu organización o tu cuenta y tocá <strong>Confirm</strong>. Escribí el nombre de la app y guardá.',
      },
      {
        title: 'PASO 3 — Completá los datos básicos y la plataforma Web',
        detail: 'En la página de la app, bajá a <strong>App details → Basic information</strong>: subí un <strong>App icon</strong> (imagen cuadrada, 1024x1024), escribí el <strong>App name</strong>, elegí una <strong>Category</strong> y una <strong>Description</strong> corta. En <strong>Platforms</strong>, tocá la pestaña <strong>Web</strong> y pegá la URL de tu sitio (ej: <code>https://tudominio.com</code>). Si los campos se ven en gris y no se pueden editar, fijate que el interruptor de arriba esté en <strong>Production</strong> (no en Sandbox).',
      },
      {
        title: 'PASO 4 — Agregá los productos y la URL de callback',
        detail: 'Tocá <strong>Add products</strong> (Añadir productos) y agregá <strong>Login Kit</strong> y <strong>Content Posting API</strong> (tocá <strong>Add</strong> en cada uno). En los settings de <strong>Login Kit</strong> (pestaña <strong>Web</strong>) vas a ver el campo <strong>Redirect URI</strong>: pegá ahí la URL exacta del recuadro azul de arriba: <code>{PANEL_URL}/admin/tiktok/callback</code>. Guardá los cambios.',
        pasteTo: 'Redirect URI (en la app de TikTok)',
      },
      {
        title: 'PASO 5 — Verificá que el dominio es tuyo',
        detail: 'TikTok exige verificar la propiedad de tu sitio antes de aprobar la app (obligatorio para apps creadas después del 9/9/2024: Web URL, <strong>Terms of Service URL</strong> y <strong>Privacy Policy URL</strong>). Tocá el botón <strong>URL properties</strong> (arriba en la página de la app) → <strong>Verify properties</strong> → elegí <strong>Domain</strong> (dominio) → <strong>Verify</strong>. La forma más fácil: TikTok te da un archivo para descargar que tu webmaster (o el panel, si te ofrece esa opción) tiene que subir al sitio en la ruta que te indica.',
      },
      {
        title: 'PASO 6 — Copiá el Client Key y el Client Secret',
        detail: 'En <strong>App details → Credentials</strong> están el <strong>Client key</strong> (ese es el «Client ID» que pide el wizard) y el <strong>Client secret</strong>. Copiá los dos.',
        copy: 'Client Key y Client Secret',
        pasteTo: 'Client ID / Client Secret (wizard Conectar TikTok)',
      },
      {
        title: 'PASO 7 — Presentá la app para aprobación',
        detail: 'Para PUBLICAR videos la app necesita los scopes <code>video.upload</code> y <code>video.list</code>, y TikTok solo los aprueba si presentás la app: andá a <strong>App review</strong> → explicá en detalle qué va a publicar tu app → subí un video corto que muestre el flujo completo (desde el login hasta la publicación) → tocá <strong>Submit for review</strong>. Podés probar el login con el scope <code>user.info.basic</code> apenas creás la app (sin aprobación), pero la publicación no va a funcionar hasta que el estado diga <strong>Live</strong>.',
      },
    ],
    pitfalls: [
      'Si el botón dice <strong>Connect an app</strong> en vez de «Create an app», es el portal nuevo: es el mismo paso, no te confundas.',
      'Los errores «scope not authorized» al publicar (<code>video.publish</code> / <code>video.upload</code>) significan que la app no pasó el app review: el login funciona, la publicación no. Mirá el estado en <strong>Production</strong> en la columna de la izquierda (<strong>Draft / In review / Live</strong>).',
      'La Redirect URI tiene que coincidir EXACTAMENTE con la del panel (protocolo, dominio y barra final incluidos): si no, TikTok rechaza el login con error de redirect_uri.',
      'Si los campos de la app se ven en gris, estás en modo <strong>Sandbox</strong>: pasá el interruptor de arriba a <strong>Production</strong>.',
      'TikTok Shop usa OTRAS credenciales (<code>app_key</code>/<code>app_secret</code> del Partner Center): no las mezcles con estas.',
    ],
  },

  pinterest: {
    id: 'pinterest',
    platform: 'Pinterest',
    summary: 'Creás una app en Pinterest for Developers, registrás la URL de callback y copiás el App ID y el App secret. OJO: portal en inglés.',
    officialUrl: 'https://developers.pinterest.com/apps/',
    officialLabel: 'Pinterest for Developers',
    docPath: 'docs/guides/PINTEREST_SETUP.md',
    envVars: ['PINTEREST_APP_ID', 'PINTEREST_APP_SECRET', 'PINTEREST_REDIRECT_URI', 'PINTEREST_SCOPE'],
    steps: [
      {
        title: 'PASO 1 — Entrá a Pinterest Developers',
        detail: 'Abrí <a href="https://developers.pinterest.com/apps/" target="_blank" rel="noopener noreferrer">developers.pinterest.com/apps</a> e iniciá sesión con tu cuenta de Pinterest (la común). Si es la primera vez, te pide aceptar los términos de desarrollador: aceptalos y seguí.',
      },
      {
        title: 'PASO 2 — Creá la app',
        detail: 'Tocá el botón <strong>Create app</strong> (Crear app), arriba a la derecha. Completá el formulario: <strong>Name</strong> (nombre de la app, ej: Reteia), <strong>Description</strong> (descripción corta de qué hace) y <strong>Website</strong> o <strong>Site URL</strong> (la dirección de tu sitio, ej: <code>https://tudominio.com</code>). Tocá <strong>Create app</strong> (o <strong>Save</strong>) para terminar.',
      },
      {
        title: 'PASO 3 — Anotá el App ID y el App secret',
        detail: 'Quedaste en la página de tu app: arriba de todo figuran el <strong>App ID</strong> (también llamado Client ID) y el <strong>App secret</strong> (Client Secret). Si el secret está oculto, tocá <strong>Show</strong> (Mostrar) para verlo. Copiá los dos y guardalos.',
        copy: 'App ID y App secret',
        pasteTo: 'App ID (Client ID) / App secret (Client Secret) (wizard Conectar Pinterest)',
      },
      {
        title: 'PASO 4 — Registrá la URL de callback',
        detail: 'En la MISMA página de la app, buscá la sección <strong>Redirect URIs</strong> (URI de redireccionamiento): pegá la URL exacta del recuadro azul de arriba (<code>{PANEL_URL}/admin/pinterest/callback</code>) y tocá <strong>Add</strong> / <strong>Save</strong>. OJO: tiene que quedar idéntica, sin espacios ni barra de más.',
        pasteTo: 'Redirect URI (en la app de Pinterest)',
      },
      {
        title: 'PASO 5 — Conectá la cuenta desde el panel',
        detail: 'Volvé al asistente del panel: pegá el <strong>App ID</strong> y el <strong>App secret</strong> del PASO 3 y tocá <strong>Conectar</strong>. Se abre Pinterest y te pide aceptar los permisos del panel (<code>pins:read</code>, <code>pins:write</code>, <code>boards:read</code> y <code>boards:write</code>): tocá <strong>OK / Aceptar</strong> y volvés al panel con la cuenta conectada.',
      },
    ],
    pitfalls: [
      'Si Pinterest te pide verificar tu dominio al crear la app, seguí sus instrucciones (subir un archivo HTML a tu sitio o agregar una etiqueta meta): sin eso la app puede quedar limitada.',
      'Las funciones de ANUNCIOS (Trends, catálogos, métricas de campañas) exigen acceso de nivel «Business» aprobado por Pinterest: si ves errores <strong>403</strong> aunque el login funcione, es porque faltan esos permisos, no las credenciales.',
      'Aceptá el permiso de <strong>refresh token</strong> cuando Pinterest lo pida: es lo que permite que el panel renueve el acceso solo; sin él vas a tener que reconectar cada poco.',
      'El <strong>App secret</strong> es una contraseña: no lo pegues en chats ni capturas. Si se filtra, generá uno nuevo desde la página de la app.',
    ],
  },

  linkedin: {
    id: 'linkedin',
    platform: 'LinkedIn (incluye Community Management API)',
    summary: 'Creás una app en LinkedIn Developers y registrás las tres URLs de callback del panel. Para métricas de página usás el producto Community Management API, que exige una app dedicada.',
    officialUrl: 'https://www.linkedin.com/developers/apps',
    officialLabel: 'LinkedIn Developers',
    docPath: 'docs/guides/LINKEDIN_SETUP.md',
    envVars: [
      'LINKEDIN_CLIENT_ID', 'LINKEDIN_CLIENT_SECRET', 'LINKEDIN_REDIRECT_URI',
      'LINKEDIN_PAGE_CLIENT_ID', 'LINKEDIN_PAGE_CLIENT_SECRET', 'LINKEDIN_PAGE_REDIRECT_URI',
      'LINKEDIN_COMMUNITY_CLIENT_ID', 'LINKEDIN_COMMUNITY_CLIENT_SECRET', 'LINKEDIN_COMMUNITY_REDIRECT_URI',
    ],
    steps: [
      {
        title: 'PASO 1 — Entrá a LinkedIn Developers',
        detail: 'Abrí <a href="https://www.linkedin.com/developers/apps" target="_blank" rel="noopener noreferrer">linkedin.com/developers/apps</a> e iniciá sesión con tu cuenta de LinkedIn. OJO: las pantallas de LinkedIn están en inglés y usamos los textos exactos de los botones.',
      },
      {
        title: 'PASO 2 — Creá la app',
        detail: 'Tocá el botón <strong>Create app</strong>. Completá: <strong>App name</strong> (el nombre que quieras, ej: Reteia), <strong>LinkedIn Page</strong> (elegí la página de tu empresa en el desplegable: solo aparecen páginas donde seas administrador) y subí un <strong>App logo</strong> (cualquier cuadrado, ej: el logo de tu empresa). El resto de los campos es opcional. Tocá <strong>Create app</strong>. Si te aparece una verificación, completala.',
      },
      {
        title: 'PASO 3 — Anotá el Client ID y el Client Secret',
        detail: 'Ya dentro de la app, arriba hay una pestaña que dice <strong>Auth</strong>: tocala. En la sección <strong>Application credentials</strong> vas a ver <strong>Client ID</strong> (un número) y <strong>Primary Client Secret</strong> (oculto: tocá <strong>Show</strong> para verlo). Copiá los dos y guardalos: los vas a pegar en el paso final.',
        copy: 'Client ID y Client Secret',
        pasteTo: 'Client ID / Client Secret (wizard Conectar LinkedIn)',
      },
      {
        title: 'PASO 4 — Agregá los productos que vas a usar',
        detail: 'Tocá la pestaña <strong>Products</strong>. Vas a ver una grilla de productos. Agregá estos dos tocando <strong>Add</strong> en cada uno: <strong>Sign In with LinkedIn using OpenID Connect</strong> (permite que la cuenta personal inicie sesión) y <strong>Share on LinkedIn</strong> (permite publicar). No agregues <strong>Community Management API</strong> acá: por una restricción de LinkedIn solo puede ser producto único de una app (lo resolvemos en el PASO 6).',
      },
      {
        title: 'PASO 5 — Registrá las 3 URLs de callback',
        detail: 'Volvé a la pestaña <strong>Auth</strong>. Bajá hasta <strong>Authorized redirect URLs for your app</strong>. Ahí hay un campo de texto y un botón <strong>Add</strong>: pegá UNA URL exacta, tocá <strong>Add</strong>, y repetí con las otras dos. Las tres URL están en los recuadros azules de más arriba con su botón Copiar: <code>{PANEL_URL}/admin/linkedin/callback</code> (perfil personal), <code>{PANEL_URL}/admin/linkedin/page-callback</code> (página de empresa) y <code>{PANEL_URL}/admin/linkedin/community-callback</code> (Community API). Cuando las tres estén listadas abajo, tocá <strong>Update URL</strong>. OJO: tienen que quedar idénticas, sin espacios ni barra de más.',
        pasteTo: 'Redirect URI (en la pestaña Auth de la app de LinkedIn)',
      },
      {
        title: 'PASO 6 — (Solo métricas de página) Community Management API: app aparte',
        detail: 'Si vas a usar <strong>analytics y métricas de páginas</strong>, LinkedIn exige que el producto <strong>Community Management API</strong> sea el ÚNICO de la app (restricción legal de LinkedIn, no del panel). Si intentás agregarlo y te aparece un error que dice que debe ser el único producto, es por esto. Solución: volvé al PASO 2 y <strong>creá una SEGUNDA app dedicada</strong> solo a esto (podés llamarla igual + « Community»), agregale SOLO el producto Community Management API, registrá su callback <code>{PANEL_URL}/admin/linkedin/community-callback</code> y usá su Client ID/Secret en el wizard con Tipo de cuenta = Community API.',
        pasteTo: 'Client ID / Client Secret, con Tipo de cuenta = Community API',
      },
      {
        title: 'PASO 7 — Verificá los permisos (scopes)',
        detail: 'En la pestaña <strong>Auth</strong>, sección <strong>OAuth 2.0 scopes</strong>, tienen que estar marcados: <strong>r_liteprofile</strong>, <strong>r_emailaddress</strong> y <strong>w_member_social</strong> (los dos primeros vienen con Sign In with LinkedIn, el último con Share on LinkedIn). OJO: en las apps creadas después de agosto 2023 los dos primeros se llaman <strong>openid</strong>, <strong>profile</strong> y <strong>email</strong> (variante OpenID Connect): marcá los que veas listados, son el equivalente. Si alguno falta, marcalo y tocá <strong>Update Scope</strong>. Para publicar como página también hacen falta <strong>w_organization_social</strong> y <strong>rw_organization_admin</strong>.',
      },
      {
        title: 'PASO 8 — Conectá la cuenta en el panel',
        detail: 'Volvé al asistente: pegá el <strong>Client ID</strong> y el <strong>Client Secret</strong> del PASO 3, elegí el <strong>Tipo de cuenta</strong> (perfil, página o Community API) y tocá <strong>Conectar</strong>. Se abre LinkedIn: aceptá todos los permisos que te pida y volvés al panel con la cuenta conectada. Si LinkedIn dice que falta una redirect URL, revisá el PASO 5.',
      },
    ],
    pitfalls: [
      'Perfil (Member) y Community API son <strong>DOS credenciales separadas</strong> dentro del panel: si vas a publicar con tu cuenta personal Y leer métricas de página, cargá las dos. Si usás una sola app de LinkedIn para todo, el mismo Client ID/Secret va en las dos credenciales, cada una con su redirect (…/linkedin/callback y …/linkedin/community-callback); guardar una NO pisa la otra.',
      'En el PASO 2, tu cuenta tiene que ser <strong>administrador de la página de LinkedIn</strong> de la empresa: si no aparece en el desplegable, pedile a un admin de la página que te agregue.',
      'La restricción del Community Management API es de LinkedIn: <strong>un producto por app</strong>. Tené apps separadas para publicar y para métricas.',
      'Los tokens de LinkedIn expiran (≈60 días): el panel los renueva solo con el refresh token, así que aceptá el permiso de renovación cuando conectés la cuenta.',
      'El <strong>Client Secret</strong> es una contraseña: no lo pegues en chats ni capturas. Si se filtra, tocá <strong>Reset</strong> en la pestaña Auth para generar uno nuevo.',
      'LinkedIn no ofrece API pública para mensajes directos: es una limitación del proveedor, no algo configurable.',
      'Si al conectar te da «redirect_uri no coincide», casi seguro es que una de las 3 URLs del PASO 5 quedó distinta (falta el puerto, sobra una barra, etc.). Copiala siempre con el botón Copiar del recuadro azul.',
    ],
  },

  google: {
    id: 'google',
    platform: 'Google Cloud (Google Business, Looker Studio, Analytics)',
    summary: 'Creás un proyecto en Google Cloud Console, configurás la pantalla de consentimiento OAuth (obligatoria antes de las credenciales) y generás un Client ID/Secret de tipo aplicación web. OJO: desde 2025 Google muestra el Client Secret UNA sola vez, al crearlo.',
    officialUrl: 'https://console.cloud.google.com/',
    officialLabel: 'Google Cloud Console',
    docPath: 'docs/guides/GOOGLE_BUSINESS_SETUP.md',
    envVars: ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'GOOGLE_REDIRECT_URI'],
    steps: [
      {
        title: 'PASO 1 — Entrá a Google Cloud Console y creá el proyecto',
        detail: 'Abrí <a href="https://console.cloud.google.com/" target="_blank" rel="noopener noreferrer">console.cloud.google.com</a> e iniciá sesión con tu cuenta de Google. Arriba de todo hay un selector de proyectos: tocálo → <strong>New project</strong> (Nuevo proyecto). En <strong>Project name</strong> escribí un nombre reconocible (ej: <em>reteia-panel</em>) y tocá <strong>Create</strong> (Crear). Esperá unos segundos a que aparezca la notificación de «Project created» y tocá el selector de nuevo para ENTRAR a tu proyecto nuevo: si no, seguís trabajando en otro proyecto.',
      },
      {
        title: 'PASO 2 — Configurá la pantalla de consentimiento OAuth',
        detail: 'Tocá el menú hamburguesa <strong>≡</strong> (arriba a la izquierda) → <strong>APIs y servicios</strong> (APIs &amp; Services) → <strong>Pantalla de consentimiento de OAuth</strong> (OAuth consent screen; en cuentas nuevas puede aparecer como <strong>Google Auth Platform → Branding</strong>). Elegí <strong>External</strong> (Externo) en User type y tocá <strong>Create</strong>. Completá solo los obligatorios: <strong>App name</strong> (ej: Reteia), <strong>User support email</strong> (tu email) y, bajando hasta el final, <strong>Developer contact information</strong> (tu email). Tocá <strong>Save and Continue</strong> hasta terminar las 4 secciones. Este paso es OBLIGATORIO: si lo saltás, el PASO 5 falla.',
      },
      {
        title: 'PASO 3 — Agregá tu email como usuario de prueba',
        detail: 'En esa misma pantalla, la app queda en modo <strong>Testing</strong> (Pruebas). Andá a la sección <strong>Test users</strong> (Usuarios de prueba) → tocá <strong>Add users</strong> (Agregar usuarios) → escribí tu email de Google → <strong>Save</strong>. Si no hacés esto, Google bloquea la conexión con el error «Access blocked: this app is in testing» aunque todo esté bien configurado.',
      },
      {
        title: 'PASO 4 — Habilitá las APIs que vas a usar',
        detail: 'Menú <strong>≡</strong> → <strong>APIs y servicios</strong> → <strong>Biblioteca</strong> (Library) → en el buscador escribí el nombre EXACTO → tocala → tocá <strong>Enable</strong> (Habilitar). OJO: «Google Business Profile API» ya NO existe en la biblioteca: Google renombró esas APIs. Para <strong>Google Business</strong> habilitá estas TRES (buscalas una por una): <strong>My Business Account Management API</strong> (lista tus cuentas y ubicaciones), <strong>My Business Business Information API</strong> (lee y actualiza los datos de la ficha) y <strong>Business Profile Performance API</strong> (métricas de vistas y clics). Las tres funcionan con el mismo scope <code>business.manage</code>. Para <strong>YouTube</strong> habilitá <strong>YouTube Data API v3</strong>; para <strong>Looker Studio</strong>, <strong>Looker Studio API</strong>.',
      },
      {
        title: 'PASO 5 — Creá el Client ID con la URL de callback',
        detail: 'Menú <strong>≡</strong> → <strong>APIs y servicios</strong> → <strong>Credenciales</strong> (Credentials) → tocá <strong>Create OAuth client ID</strong> (Crear ID de cliente de OAuth; si te manda a la pantalla de consentimiento, completá el PASO 2 y volvé). En <strong>Application type</strong> elegí <strong>Web application</strong> (Aplicación web). En <strong>Authorized redirect URIs</strong> tocá <strong>Add URI</strong> y pegá la URL exacta del recuadro azul del wizard que estés siguiendo: <code>{PANEL_URL}/admin/google-business/callback</code> (Google Business), <code>{PANEL_URL}/admin/youtube/callback</code> (YouTube) o <code>{PANEL_URL}/admin/integrations/looker-studio/callback</code> (Looker Studio). Podés agregar las tres en el mismo cliente. Tocá <strong>Create</strong> (Crear).',
      },
      {
        title: 'PASO 6 — Guardá AHORA el Client ID y el Client Secret',
        detail: 'Apretás <strong>Create</strong> y Google te muestra un cartel con el <strong>Client ID</strong> y el <strong>Client Secret</strong> y un botón <strong>Download JSON</strong>: copiá los dos de una, porque OJO: desde 2025 Google muestra el secret completo SOLO en este momento; después solo vas a ver los últimos 4 caracteres. Si no lo guardaste, no pasa nada: andá a <strong>Credenciales</strong>, tocá tu cliente → <strong>Add secret</strong> → y usá el secret nuevo.',
        copy: 'Client ID y Client Secret',
        pasteTo: 'Client ID / Client Secret (wizard Conectar Google Business, YouTube o Looker Studio)',
      },
    ],
    pitfalls: [
      'La API ya NO se llama «Google Business Profile API»: ese nombre no existe en la biblioteca. Las entradas correctas son <strong>My Business Account Management API</strong>, <strong>My Business Business Information API</strong> y <strong>Business Profile Performance API</strong>.',
      'El <strong>Client Secret</strong> se muestra una sola vez (cambio de Google de 2025): si solo ves 4 caracteres, tocá <strong>Add secret</strong> en la página del cliente y usá el secret nuevo.',
      'En modo <strong>Testing</strong> el token caduca a los 7 días y Google bloquea a quien no sea usuario de prueba: si la conexión «se desconecta sola» o ves «Access blocked: this app is in testing», es por esto. Pasala a <strong>In production</strong> (Publish app) cuando esté lista.',
      'El Client ID termina en <code>.apps.googleusercontent.com</code>: si tu ID no tiene ese formato, copiaste otra cosa.',
      'Si Google dice <code>redirect_uri_mismatch</code>, la URI del PASO 5 no coincide con la del panel: copiala siempre con el botón Copiar del recuadro azul. OJO: los cambios pueden tardar de 5 minutos a unas horas en aplicarse.',
      'Cada integración necesita su PROPIA URI registrada: tener solo la de Google Business no alcanza para YouTube o Looker Studio.',
      'El Client Secret es una contraseña: no lo pegues en chats ni capturas. Si se filtra, creá uno nuevo con <strong>Add secret</strong>.',
    ],
  },

  hubspot: {
    id: 'hubspot',
    platform: 'HubSpot',
    summary: 'Creás una app OAuth en HubSpot Developers, le asignás los permisos (scopes) del CRM y registrás la URL de callback del panel. La configuración se guarda en el panel, no en el .env.',
    officialUrl: 'https://developers.hubspot.com/',
    officialLabel: 'HubSpot Developers',
    docPath: 'docs/guides/HUBSPOT_CONNECTOR.md',
    envVars: [],
    steps: [
      {
        title: 'PASO 1 — Entrá a HubSpot Developers',
        detail: 'Abrí <a href="https://developers.hubspot.com/" target="_blank" rel="noopener noreferrer">developers.hubspot.com</a> e iniciá sesión con tu cuenta de HubSpot (la misma del CRM). Si es la primera vez que creás algo, te pide aceptar los términos de desarrollador: aceptalos y seguí. OJO: el portal está en inglés y usamos los textos exactos de los botones.',
      },
      {
        title: 'PASO 2 — Creá la app',
        detail: 'Tocá <strong>Apps</strong> en el menú de arriba → tocá el botón <strong>Create app</strong> (Crear app). Escribí el nombre (ej: Reteia) y tocá <strong>Create</strong>. OJO: si te ofrece elegir el tipo de app, elegí <strong>Public app</strong>: las «private apps» usan un token de acceso directo (no Client ID/Secret OAuth) y NO sirven para este conector.',
      },
      {
        title: 'PASO 3 — Registrá la URL de callback',
        detail: 'Dentro de tu app, tocá la pestaña <strong>Auth</strong>. Bajá a la sección <strong>Redirect URLs</strong> → tocá <strong>Add redirect URL</strong> → pegá la URL exacta del recuadro azul de arriba: <code>{PANEL_URL}/admin/integrations/hubspot/oauth/callback</code> → tocá <strong>Save changes</strong> (Guardar cambios). OJO: sin guardar, el cambio no queda registrado.',
        pasteTo: 'Redirect URI (paso HubSpot del wizard Conectores CRM y Slack)',
      },
      {
        title: 'PASO 4 — Asigná los scopes (permisos)',
        detail: 'En esa MISMA pestaña <strong>Auth</strong>, bajá a la sección <strong>Scopes</strong> → tocá <strong>Add new scope</strong> → en el buscador escribí <code>oauth</code> y marcá ese checkbox (es el permiso que permite renovar el acceso solo, sin él la cuenta se desconecta cada poco) → buscá <code>crm.objects.contacts</code> y marcá <code>crm.objects.contacts.read</code> y <code>crm.objects.contacts.write</code> → tocá <strong>Update</strong>. Si vas a sincronizar empresas o deals, agregá también <code>crm.objects.companies.*</code> / <code>crm.objects.deals.*</code>. Consejo: pedí solo lo que uses, porque cada permiso aparece en la pantalla de autorización que ve el cliente.',
        pasteTo: 'Scopes (paso HubSpot del wizard)',
      },
      {
        title: 'PASO 5 — Copiá el Client ID y el Client Secret',
        detail: 'Todavía en la pestaña <strong>Auth</strong>, arriba de todo (sección <strong>Auth settings</strong>) figuran el <strong>Client ID</strong> y el <strong>Client Secret</strong>. Copiá los dos y pegalos en los campos del wizard del panel para guardar la conexión.',
        copy: 'Client ID y Client Secret',
        pasteTo: 'Client ID / Client Secret (paso HubSpot del wizard)',
      },
    ],
    pitfalls: [
      'Si creaste una <strong>private app</strong> por error (la que usa un «Access token» en vez de Client ID/Secret), el conector no funciona: borrala y creá una public app como en el PASO 2.',
      'Los scopes son granulares por objeto: para sincronizar empresas o deals además de contactos, agregá también <code>crm.objects.companies.*</code> / <code>crm.objects.deals.*</code> en el PASO 4.',
      'Si al conectar la cuenta ves un error de <code>redirect_uri</code>, es que la URL del PASO 3 quedó distinta a la del campo Redirect URI del wizard: copiala siempre desde el recuadro azul.',
      'El Client Secret y los tokens se cifran con la clave del panel (<code>PANEL_ENCRYPTION_KEY</code>) antes de guardarse: no hace falta que hagas nada, pero no los busques legibles en la base de datos.',
    ],
  },

  salesforce: {
    id: 'salesforce',
    platform: 'Salesforce',
    summary: 'Creás una Connected App dentro de tu cuenta de Salesforce, habilitás OAuth con los scopes api y refresh_token, y copiás el Consumer Key y el Consumer Secret (Salesforce llama distinto al Client ID/Secret). OJO: interfaz en inglés.',
    officialUrl: 'https://developer.salesforce.com/',
    officialLabel: 'Salesforce Developers',
    docPath: 'docs/guides/SALESFORCE_CONNECTOR.md',
    envVars: [],
    steps: [
      {
        title: 'PASO 1 — Entrá a tu cuenta de Salesforce y abrí Setup',
        detail: 'Iniciá sesión en <code>login.salesforce.com</code> con tu usuario de Salesforce. Arriba a la derecha tocá el ícono de <strong>engranaje ⚙️</strong> → en el menú que se abre, elegí <strong>Setup</strong> (Configuración). Se abre la pantalla de administración, con una barra de búsqueda arriba que dice <strong>Quick Find</strong> (Búsqueda rápida).',
      },
      {
        title: 'PASO 2 — Abrí App Manager',
        detail: 'En la barra <strong>Quick Find</strong> escribí <code>App Manager</code> → tocá la opción <strong>App Manager</strong> que aparece debajo (<strong>Platform Tools → Apps → App Manager</strong>). OJO: si App Manager NO aparece en los resultados, tu usuario no tiene permisos de administrador: pedile a quien administre la cuenta de Salesforce que te los dé (o que cree la app por vos siguiendo esta guía).',
      },
      {
        title: 'PASO 3 — Creá la Connected App',
        detail: 'Tocá el botón <strong>New Connected App</strong> (arriba a la derecha). Completá: <strong>Connected App Name</strong> (el nombre, ej: Reteia — el <strong>API Name</strong> se completa solo) y <strong>Contact Email</strong> (tu email). El resto de las secciones de arriba dejalo como está.',
      },
      {
        title: 'PASO 4 — Activá OAuth y registrá la URL de callback',
        detail: 'Bajá hasta la sección <strong>API (Enable OAuth Settings)</strong> → marcá el checkbox <strong>Enable OAuth Settings</strong> (Habilitar OAuth): aparecen campos nuevos. En <strong>Callback URL</strong> pegá la URL exacta del recuadro azul de arriba: <code>{PANEL_URL}/admin/integrations/salesforce/oauth/callback</code>. En <strong>Selected OAuth Scopes</strong>: en la lista de la IZQUIERDA (<strong>Available OAuth Scopes</strong>) elegí <strong>Manage user data via APIs (api)</strong> → tocá la flecha <strong>Add</strong> para pasarla al cuadro de la derecha, y lo mismo con <strong>Perform requests at any time (refresh_token, offline_access)</strong>. Estos dos son los que usa el panel: el primero lee y escribe datos, y el segundo permite renovar el acceso solo.',
        pasteTo: 'Redirect URI (paso Salesforce del wizard Conectores CRM y Slack)',
      },
      {
        title: 'PASO 5 — Guardá y esperá',
        detail: 'Bajá hasta el final y tocá <strong>Save</strong> (Guardar). Salesforce muestra un aviso de que la app puede tardar de <strong>2 a 10 minutos</strong> en estar disponible: esperá ese tiempo antes de conectar, si no el primer intento falla por algo que ya se va a arreglar solo.',
      },
      {
        title: 'PASO 6 — Copiá el Consumer Key y el Consumer Secret',
        detail: 'Volvé a <strong>App Manager</strong> (Quick Find → App Manager): tocá la <strong>flechita ▼</strong> a la izquierda de tu app → <strong>Manage</strong> → tocá el botón <strong>Manage Consumer Details</strong>. OJO: Salesforce te pide verificar tu identidad y te manda un <strong>código por email</strong>: escribilo para continuar. Ahí están el <strong>Consumer Key</strong> (ES lo que el wizard llama Client ID) y el <strong>Consumer Secret</strong> (es el Client Secret): tocá <strong>Copy</strong> en cada uno.',
        copy: 'Consumer Key y Consumer Secret',
        pasteTo: 'Client ID / Client Secret (paso Salesforce del wizard)',
      },
      {
        title: 'PASO 7 — Completá Login URL, Instance URL y Redirect URI en el wizard',
        detail: 'En el wizard del panel completá también: <strong>Login URL</strong> = <code>https://login.salesforce.com</code> (ya viene así por defecto) o <code>https://test.salesforce.com</code> si tu cuenta es un sandbox; <strong>Instance URL</strong> = la dirección de tu organización que ves en la barra del navegador mientras estás logueado (ej: <code>https://miempresa.my.salesforce.com</code>); <strong>Redirect URI</strong> = la misma URL del PASO 4, ya viene precargada: no la cambies.',
        pasteTo: 'Login URL / Instance URL (paso Salesforce del wizard)',
      },
    ],
    pitfalls: [
      'En Salesforce el «Client ID» se llama <strong>Consumer Key</strong> y el «Client Secret» <strong>Consumer Secret</strong>: son lo mismo con otro nombre; no busques un campo que diga Client ID porque no existe.',
      'Si <strong>Manage Consumer Details</strong> no muestra nada o pide verificación, mirá tu email: Salesforce manda un código; sin ese paso no se puede copiar el Consumer Secret.',
      'Si tu organización es un <strong>sandbox</strong> (dirección tipo <code>miempresa--sandbox.salesforce.com</code>), cambiá la Login URL a <code>https://test.salesforce.com</code>: si no, el login da <code>invalid grant</code>.',
      'Salesforce tarda <strong>2 a 10 minutos</strong> en activar la Connected App: si el primer intento de conexión falla con un error de OAuth, esperá 10 minutos y probá de nuevo antes de tocar nada.',
      'La política «OAuth policies» de tu organización puede bloquear apps nuevas (error <code>user hasn’t approved this consumer</code>): el administrador lo ajusta en Setup → buscá tu app en App Manager → <strong>Manage → Edit policies → Permitted Users</strong> → All users may self-authorize.',
    ],
  },
};

/**
 * credentialTutorialPanel - Render the collapsible "¿Cómo consigo estas
 * credenciales?" block for a platform wizard step.
 *
 * The content comes from CREDENTIAL_TUTORIALS so every wizard renders the same
 * text and the drift test can assert coverage per wizard.
 *
 * @param id - Tutorial id (key of CREDENTIAL_TUTORIALS).
 * @returns HTML fragment with a <details> block, or an empty string for unknown ids.
 */
export function credentialTutorialPanel(id: string): string {
  const t = CREDENTIAL_TUTORIALS[id];
  if (!t) return '';
  return renderTutorialPanel(t);
}

/**
 * renderTutorialPanel - Render the collapsible tutorial block for any
 * CredentialTutorial object.
 *
 * Shared by credentialTutorialPanel (platform OAuth tutorials) and by
 * service-tutorials.ts (API keys, tokens and webhook setup tutorials), so all
 * embedded tutorials render the same markup and styles.
 *
 * @param t - Tutorial definition (steps, pitfalls, links).
 * @returns HTML fragment with a <details> block.
 */
export function renderTutorialPanel(t: CredentialTutorial): string {
  const steps = t.steps.map((s, i) => `
    <li>
      <strong>${i + 1}. ${escapeHtml(s.title)}</strong>
      <p>${s.detail}</p>
      ${s.copy ? `<p class="ct-copy">📋 Copiá: <code>${escapeHtml(s.copy)}</code></p>` : ''}
      ${s.pasteTo ? `<p class="ct-paste">➡️ Pegalo en: <em>${escapeHtml(s.pasteTo)}</em></p>` : ''}
    </li>`).join('');
  const pitfalls = t.pitfalls.map((p) => `<li>${p}</li>`).join('');
  // CW-128: real window capture when one exists in the manifest; '' otherwise.
  const shot = tutorialShotImg(t.id);
  return `
    <style>${credentialTutorialCss()}</style>
    <details class="credential-tutorial" data-tutorial="${escapeHtml(t.id)}">
      <summary>❓ ${escapeHtml(t.panelTitle ?? '¿Cómo consigo estas credenciales?')} — ${escapeHtml(t.platform)}</summary>
      <div class="credential-tutorial-body">
        <p>${t.summary}</p>
        ${shot}
        <ol class="credential-tutorial-steps">${steps}</ol>
        <div class="info-box info-box-warning">
          <strong>⚠️ Ojo con esto</strong>
          <div><ul>${pitfalls}</ul></div>
        </div>
        <p class="credential-tutorial-links">
          ${t.officialUrl ? `<a href="${escapeHtml(t.officialUrl)}" target="_blank" rel="noopener noreferrer" class="official-link">🔗 ${escapeHtml(t.officialLabel)}</a>` : ''}
          <a href="/admin/docs/${escapeHtml(t.docPath.replace(/^docs\//, ''))}" target="_blank" rel="noopener noreferrer">📖 Guía completa en la documentación del panel →</a>
        </p>
      </div>
    </details>
  `;
}

/**
 * credentialTutorialCss - Styles for the tutorial panel.
 *
 * @returns CSS rules as a single string.
 */
export function credentialTutorialCss(): string {
  return `
    .credential-tutorial { margin: 16px 0; border: 1px dashed var(--border, #475569); border-radius: 8px; background: rgba(148, 163, 184, 0.06); }
    .credential-tutorial > summary { cursor: pointer; padding: 12px 16px; font-weight: 600; }
    .credential-tutorial-body { padding: 0 16px 16px; }
    .credential-tutorial-steps { margin: 8px 0 16px; padding-left: 0; list-style: none; }
    .credential-tutorial-steps > li { margin-bottom: 14px; padding-left: 12px; border-left: 3px solid var(--border, #475569); }
    .credential-tutorial-steps p { margin: 6px 0; }
    .credential-tutorial-steps .ct-copy code { background: rgba(148, 163, 184, 0.15); padding: 2px 6px; border-radius: 4px; }
    .credential-tutorial-links { display: flex; gap: 16px; flex-wrap: wrap; margin-top: 12px; }
    .tutorial-shot { margin: 12px 0 16px; }
    .tutorial-shot img { display: block; width: 100%; max-width: 860px; height: auto; border: 1px solid var(--border, #475569); border-radius: 8px; background: var(--surface, #0f172a); }
    .tutorial-shot figcaption { margin-top: 6px; font-size: 0.8rem; color: var(--muted, #94a3b8); }
  `;
}
