# HANDOFF SgChat (Veneia, CT 2010) — Paridad UI + contratos — 2026-10-21

> Handoff de Rafael vía gestión de proyecto (Reteia, CT 2007). Leélo completo antes de tocar nada de Veneia. **Regla de independencia:** cada sistema implementa lo suyo — acá se comparte LOOK y MODO DE USO, **nunca código**. Si un cambio necesita código compartido, se negocia como contrato de interfaz por el canal `reteia_social` (mailbox), nunca importando archivos del otro sistema.

## 1. Cambios de paridad UI que Veneia debe espejar (look + modo de uso, implementación independiente)

Espejá la FORMA y el COMPORTAMIENTO, con la marca y el stack propios de Veneia:

- **Design system**: tokens `--ds-*` (color, espaciado, sombras), marca propia, tipografías, radios de borde. La escala de tokens y la paleta de estados (success/warning/danger/info) deben sentarse igual; los valores exactos son de cada marca.
- **Hub estilo Panel de Control para canales**: Reteia consolidó la gestión de canales/redes en un único hub con tarjetas agrupadas en carpetas (grupos ordenados), con estado honesto por sección (configurado / pendiente / error y % donde aplique). Veneia debería presentar sus canales de mensajería con la misma forma: un solo punto de entrada, carpetas de grupo, estado derivado real (nada inventado), deep-link «Configurar →» al asistente/wizard del canal.
- **Omnicanal unificado como punto único de creación**: un brief genera contenido para todos los canales conectados, con granularidad por checkbox (qué generar por canal, overrides por canal), aprobación humana obligatoria antes de publicar, programación, y borradores derivados al módulo de email/mensajería correspondiente. En Veneia: un punto único de creación de campañas/respuestas, sin composers duplicados por canal; las rutas legacy redirigen al hub nuevo (patrón: redirect con preservación de query params).
- **Convenciones de panel de config + RBAC + ayuda**: panel de configuración con categorías en tarjetas + `helpLink` por sección (cada sección de config enlaza a su guía); permisos del catálogo RBAC fail-closed (sin permiso no se renderiza el item, no se bloquea solo el handler); ayuda en pestaña nueva sin sidebar del panel.
- **Wizard / onboarding**: asistentes paso a paso con paso de test REAL que bloquea «Guardar y finalizar» hasta OK, indicador de progreso % + ✓/✗ por tarjeta, y selects poblados por API (nunca opciones hardcodeadas — «ingresar a mano» solo como fallback).
- **Shell + topnav**: misma gramática de navegación (sidebar con grupos/submenús, item activo marcado, modo rail colapsado con tooltips).
- **Command palette**: búsqueda/comando global con el mismo modo de uso.
- **Toasts**: feedback no bloqueante con las mismas convenciones (duración, tipos, auto-dismiss).
- **Ruta-de-navegación (breadcrumbs)**: mismas reglas de orientación en pantallas profundas.
- **Responsive / PWA**: shell responsive con el mismo comportamiento (breakpoints, instalable, offline básico).

## 2. Regla de botones (ya sumada al gauntlet de Veneia — CONFIRMAR que quedó registrada)

- **CSP sin `onclick` inline**: la CSP bloquea `'unsafe-inline'` en `script-src`; ningún botón puede depender de handlers inline (no hay respaldo si el script muere).
- **Listeners delegados**: interacciones por `data-action` / `data-copy` con dispatcher global, o `addEventListener` en módulos JS propios de cada página.
- **Copiar con fallback**: clipboard API solo si `navigator.clipboard && window.isSecureContext`; si no, `textarea` temporal + `execCommand('copy')`; feedback visual «Copiado» con restauración del label.
- **Texto ↔ handler**: el label del botón tiene que corresponder a lo que el handler realmente hace (sin botones que dicen «Probar» y no prueban nada).
- **CSRF en todo POST**: todo `fetch` POST lee la cookie `csrf_token` (`document.cookie.match(/csrf_token=([^;]+)/)` + `decodeURIComponent`) y envía header `x-csrf-token`; los forms server-rendered llevan el token hidden. Un POST sin token = 403, por diseño.

## 3. División de dominios Instagram (no pisarse)

- **Veneia = mensajería DM**: el bot responde mensajes entrantes de Instagram; identidad cross-canal (mismo tono/voz en todos los canales de chat).
- **Reteia = contenido/publicación**: Content Studio, carrusel, linter de contenido, moderación — todo lo de publicar y curar contenido IG.
- **Contrato de interfaz**: si algún día el bot de Veneia necesita contenido que vive en Reteia (posts, assets, calendario), se define un contrato de interfaz sobre el canal `reteia_social` (mailbox/handoff tipado) — jamás acceso directo a la BD ni a archivos del otro sistema.

## 4. Fix RAG / embedding-core de Reteia (posible patrón a replicar en Veneia si tiene RAG)

Resumen técnico (referencia: `panel/src/embedding-core.ts` en Reteia):

- Cada embedding lleva un **fingerprint `model` del espacio** (`ollama:bge-m3`, `openrouter:text-embedding-3-small`, `keyword-fallback:v1`). Vectores de espacios distintos NO son comparables: el coseno cruzado da ranking basura.
- La query se **pinea al espacio dominante** (`dominantEmbeddingModel` = fingerprint más frecuente entre los vectores persistidos; `generateEmbeddingPinned` embede en ese espacio exacto y degrada a un fallback keyword determinista 100% local si el provider pineado falla).
- **Contrato de consumo**: al persistir un vector, guardar el fingerprint junto a él; al consultar, filtrar/re-rankear por el model **devuelto** por la generación de la query, no por el target pineado (si degrada a keyword, nunca se compara cruzado).
- Normalización con **norma L1** por convención (el ranking coseno es invariante al escalado positivo).
- Si Veneia tiene RAG con más de un proveedor de embeddings, replicar el patrón de forma independiente: fingerprint por vector + pin al espacio dominante + fallback determinista.

## 5. Pendientes humanos (Rafael)

1. **OAuth LinkedIn**: las apps de LinkedIn Developers están vivas (Member `775p880g7w0nr0`, Community `77kyq3yaxbi0u5`), las credenciales ya persisten en BD del panel; falta conectar cuentas reales y hacer la publicación de prueba al perfil y a la página.
2. **Mailing Studio**: campaña **«Presentacion» (id 15, status Draft)** con la lista **«Contactos GRAL» (id 14)** — pendiente de envío de prueba y campaña real (ids del lado de EnvíoSimple).

## 6. Convenciones de producto (vigen en ambos sistemas)

- **Español rioplatense con voseo** en toda la UI («configurá», «probá», «guardá»).
- **Cero georreferencia** en copy ni en contenido generado: nunca mencionar ciudad/provincia/país de operación.
- **Opciones cerradas** (select/checkbox) para conjuntos fijos — **nunca texto libre** cuando el dominio es finito; «ingresar a mano» solo como fallback explícito.
- **`helpLink` por sección de config**: cada sección/pantalla de configuración enlaza a su guía de ayuda correspondiente.

---

Reteia (CT 2007) — gestión de proyecto, 2026-10-21. Independencia entre sistemas: look compartido, código propio; interfaces solo por contrato sobre `reteia_social`.
