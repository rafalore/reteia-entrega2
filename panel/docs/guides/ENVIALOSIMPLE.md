---
title: "Guía: Reteia Mailing (Email Marketing)"
description: Creá listas, sumá contactos y lanzá campañas de email marketing de tu marca desde el panel, con tu API key de mailing cifrada y test de conexión integrado.
audience: user
tags: [guides, email, marketing, listas, contactos, campañas, guia]
last_verified: 2026-11-12
status: draft
---
# ✉️ Guía: Reteia Mailing

**Reteia Mailing** es el módulo de email marketing del panel: gestioná listas de contactos, das de alta suscriptores y creás, programás y enviás campañas con la marca de tu empresa, todo sin salir de Reteia.

> [!TIP]
> La API key se guarda **cifrada** en la base (`app_settings`) y nunca se muestra en la UI. El campo siempre aparece vacío: dejarlo en blanco al guardar conserva la clave actual.

---

## 1. Obtener la API key

1. Entrá a tu cuenta del servicio de mailing con tus credenciales.
2. Buscá la sección de **API / integraciones** y copiá tu **API key (v4)**.

> [!NOTE]
> El módulo usa la API **v4**. La API v3 legacy está deprecada y no es soportada.

## 2. Configurar el panel

1. Andá a **Config. avanzada → Reteia Mailing** (`/admin/settings/envialosimple`).
2. Activá el toggle **Activar Reteia Mailing**.
3. Pegá la API key en el campo **API key del servicio de mailing** y guardá.
4. Presioná **Test de conexión**: si todo va bien, vas a ver una alerta verde con el nombre de la cuenta, el email y el tipo de suscripción.

La autenticación de la API usa el header `Authorization` con la clave cruda (sin prefijo `Bearer`). El panel maneja eso automáticamente.

Si todavía no configuraste la clave, todas las secciones del módulo muestran el aviso **«Configurá tu API key para empezar»**.

## 3. Listas de contactos

En **Reteia Mailing → Ver listas de contactos** (`/admin/settings/envialosimple/lists`) podés:

- **Ver tus listas**: tabla con nombre, cantidad de contactos y fecha del último envío. Si tenés más de 100 listas, navegá con *Anterior / Siguiente*.
- **Crear una lista**: completá el nombre en el formulario *Nueva lista* y presioná **Crear lista**.
- **Renombrar una lista**: escribí el nuevo nombre en el campo de la fila y presioná **Renombrar**.
- **Eliminar una lista**: presioná **Eliminar** en la fila (pide confirmación; la acción no se puede deshacer y los contactos de la lista se desasignan de ella).
- **Ver los contactos de una lista**: presioná **Ver contactos** en la fila de la lista. Vas a ver una tabla con el email, el nombre (si está cargado) y la fecha de suscripción, también paginada.

## 4. Contactos

En la misma pantalla de listas, usá el formulario **Nuevo contacto**:

1. Escribí el **email** del contacto.
2. Elegí una **lista** en el desplegable (opcional).
   - Con lista: el contacto se crea y queda **suscrito** a esa lista.
   - Sin lista («Sin lista (solo crear)»): el contacto se crea sin asignar.

> [!NOTE]
> La suscripción se hace de a lotes de hasta 100 contactos por llamada a la API. Desde la UI esto es transparente porque los contactos se agregan de uno a la vez.

Desde la tabla de contactos de una lista también podés:

- **Editar un contacto**: corregí el email o el nombre en el formulario de la fila y presioná **Guardar**. Los campos que dejes en blanco no se modifican.
- **Dar de baja de la lista** (unsubscribe): el contacto deja de recibir envíos de esa lista pero **no se elimina** de tu cuenta. Si quiere volver, suscribilo de nuevo.
- **Eliminar el contacto**: lo borra de tu cuenta (pide confirmación). Esto no se puede deshacer.

## 5. Campañas

Andá a **Campañas de email** (`/admin/settings/envialosimple/campaigns`). Allí encontrás:

- **Tabla de campañas**: nombre, estado, cantidad de destinatarios, fecha programada, fecha de creación y acciones por fila.
- **Estado**: consulta si la campaña puede enviarse. Si hay errores, se listan en rojo con indicaciones para resolverlos (por ejemplo: *«La campaña no tiene fecha de envío: usá «Enviar ahora» o programá una fecha.»*). Las advertencias no bloqueantes (por ejemplo, *«El dominio del remitente no está autenticado (SPF/DKIM): los envíos pueden caer en spam.»*) se muestran aparte, en ámbar.
- **Reporte**: muestra el detalle de entrega (envíos, audiencia, repetidos, rebotes duros/suaves, pendientes, entregados) y de rendimiento (lecturas, lecturas únicas, clics, clics únicos, bajas, reportes de spam y compartidos).
- **Pausar / Reanudar / Detener**: controlan una campaña en curso. Detener vuelve la campaña a estado **borrador**, desde donde podés editarla y reenviarla.
- **Enviar ahora**: dispara el envío inmediato (pide confirmación antes de enviar). También podés programar el envío para una fecha y hora.
- **Editar**: abre el formulario de edición con la campaña elegida. Solo se pueden editar campañas en estado **borrador** o **detenida**; al guardar, el contenido HTML se reemplaza completo (la API no permite leer el contenido actual de una campaña).
- **Eliminar**: borra la campaña (pide confirmación; no se puede deshacer).
- **Nueva campaña**: formulario con:
  - **Nombre** de la campaña (hasta 120 caracteres).
  - **Asunto** del email (obligatorio, hasta 150 caracteres).
  - **Vista previa** (opcional, hasta 200 caracteres): el texto que se ve junto al asunto en la bandeja.
  - **Alias del remitente** (opcional): el nombre que se muestra como remitente. Si lo indicás, el **Email remitente** pasa a ser obligatorio.
  - **Email remitente** (opcional si no hay alias): tiene que ser de tu propio dominio (ver «Requisitos antes de enviar»).
  - **Responder a** (opcional): email donde llegan las respuestas de los destinatarios.
  - **Listas de destinatarios**: marcá una o más listas con checkboxes (con la cantidad de contactos de cada una).
  - **Contenido HTML** del email.
  - **Trackear clics en los links**: activado por defecto.

Al crear, la campaña queda como borrador y podés verificar su estado o enviarla desde la tabla. El envío programado se define al momento de enviar, no en la creación.

> [!NOTE]
> Los estados posibles de una campaña son: **Draft** (borrador), **Pending** (esperando envío programado), **Sending** (enviándose), **Completed** (enviada), **Paused** (pausada) y **Stopped** (detenida).

## 6. Requisitos antes de enviar

Para que tus campañas lleguen a la bandeja de entrada (y no a spam) y el botón **Enviar ahora** funcione sin errores:

- **SPF y DKIM del dominio remitente**: publicá los registros DNS que te indique tu cuenta del servicio de mailing para el dominio del *fromEmail*. Sin esto, el chequeo de estado devuelve el error de dominio no autenticado.
- **fromEmail propio del dominio**: no uses freemail genérico como remitente; usá algo del estilo `novedades@tumarca.com`.
- **DMARC**: una vez andando SPF/DKIM, sumá un registro DMARC básico (`p=none` al principio) para mejorar reputación.
- **Warmup**: si el dominio es nuevo, empezá enviando pocos cientos de emails por día a contactos que te conocen y aumentá gradualmente. Los primeros envíos masivos desde un dominio frío degradan la entregabilidad.
- **Listas limpias**: enviá solo a contactos que te dieron permiso; los rebotes y bajas altos dañan la reputación del dominio.

## 7. Webhooks entrantes

El servicio de mailing puede avisarle al panel cuando pasa algo en tus envíos: aperturas, clics, suscripciones y bajas. El panel expone un endpoint receptor y muestra los últimos 100 eventos recibidos en la página de configuración de Reteia Mailing.

1. Andá a **Config. avanzada → Reteia Mailing** y escribí un **token** en el campo *Token del webhook* (se guarda cifrado; dejalo en blanco para mantener el actual).
2. En el dashboard del servicio de mailing, registrá la URL de callback que te muestra la página: `/webhooks/mailing?token=TU_TOKEN`.
3. El panel valida cada llamada con ese token (por query `?token=` o por header `X-Mailing-Token`) y descarta reenvíos duplicados por `id` de evento.

Tipos de evento que se procesan:

| Tipo | Qué significa |
| --- | --- |
| `campaign_read` | Un destinatario abrió el email. |
| `campaign_sent` | La campaña fue enviada. |
| `campaign_click` | Un destinatario hizo clic en un link trackeado. |
| `member_subscribe` | Un contacto se suscribió a una lista. |
| `member_unsubscribe` | Un contacto se dio de baja de una lista (incluye motivo: `spam`, `tooOften`, `irrelevant`, `neverSignUp`, `alreadyUnsubscribed`, `delete`, `other`). |

Cada evento válido queda registrado en la tabla de eventos de la página y en el audit trail del panel.

> [!NOTE]
> La gestión de la URL de webhook se hace desde el dashboard del servicio de mailing: la API no expone endpoints para administrar webhooks. También podés definir el token por variable de entorno `MAILING_WEBHOOK_SECRET` si preferís no guardarlo desde la UI.

## 8. Mailing Studio (CW-190): campañas con IA, plantillas y A/B

Además de la gestión manual de campañas, el panel incluye el **Mailing Studio** en **Marketing → Mailing Studio** (`/admin/mailing-studio`). Necesitás Reteia Mailing activo (pasos 1 y 2) y al menos un LLM configurado.

### 8.1 Componer una campaña con IA

En **Nueva campaña con IA** (`/admin/mailing-studio/compose`):

1. Escribí el **objetivo de la campaña** (de qué trata, a quién va dirigida y qué querés lograr).
2. Elegí las **listas de destinatarios** con checkboxes.
3. Marcá con checkboxes **qué querés que genere la IA**: **Asunto**, **Texto de vista previa**, **Cuerpo del email** e **Imagen hero**. Podés marcar todo o solo lo que necesites; lo que no marques queda para escribir a mano. Si no marcás nada, el formulario te avisa.
4. Presioná **Generar con IA**. La IA devuelve un HTML de email **seguro para bandejas de entrada**: ancho fijo de 600px, tablas con wrappers para Outlook (MSO) y un pie obligatorio con tus redes sociales y el link de desuscripción. Todo queda editable en el editor.
5. **Imagen**: la podés generar con IA, **subirla desde tu equipo** (con límite de tamaño) o pegar una URL. El panel la guarda en el servidor y la referencia con URL absoluta para que no se rompa en los clientes de email.
6. **Plantillas**: guardá el armado como plantilla local (tabla `mailing_templates`, propia de tu tenant) y, si querés, **subila a Reteia Mailing** como plantilla reutilizable con un clic. Las plantillas de tu cuenta de mailing también se listan para partir de ellas.
7. **Guardar borrador**: queda guardado en el panel para seguir después.

### 8.2 Test de envío obligatorio

Antes de habilitar **Enviar ahora** o **Programar**, tenés que pasar por **Test de envío**: el panel crea una lista de prueba `TEST-<campaña>` con tu propio email y dispara el envío de prueba. Recién cuando el test sale bien se habilita el envío real. Al enviar, el panel consulta primero el **estado de la campaña** en Reteia Mailing y te muestra los errores o advertencias (dominio sin autenticar, sin destinatarios, etc.) antes de confirmar.

### 8.3 Test A/B

En **Test A/B** (`/admin/mailing-studio/ab`) creás una variante A y una B:

1. Definí el objetivo, el porcentaje de reparto entre A y B y las listas.
2. Para cada variante marcá qué genera la IA: **Asunto**, **Vista previa** y/o **Cuerpo** (todo tildado por defecto; si no marcás nada, avisa).
3. El panel crea las listas `AB-<campaña>-A`, `AB-<campaña>-B` y `AB-<campaña>-RESTO` y reparte los contactos **round-robin** para que las muestras sean parejas. La creación es idempotente: reintentar no duplica contactos.
4. Enviás A y B, mirás los resultados en la página de la campaña A/B (`/admin/mailing-studio/ab/<slug>`), declarás la **variante ganadora** y el panel dispara el envío de la variante ganadora a la lista `RESTO`.

### 8.4 Seguimiento

Cada campaña tiene su página de **seguimiento** (`/admin/mailing-studio/tracking/<id>`) con el reporte de entrega y rendimiento de Reteia Mailing (envíos, entregados, lecturas, clics, bajas, spam) más los **eventos de webhook** recibidos para esa campaña. Combinado con los webhooks entrantes (paso 7), ves en tiempo real quién abre y clica.

## 9. Fuera de alcance (por ahora)

Para mantener el módulo simple, estas funciones de la API del proveedor **no** están integradas: envío de prueba/vista previa de campaña (el test de envío del Mailing Studio cubre el caso de uso real), reenvío y duplicado de campañas, exclusiones de envío, campos personalizados y automatizaciones (`automation/*`). La API del proveedor tampoco expone endpoints de estadísticas agregadas ni de administración de webhooks: los reportes salen del endpoint de reporte por campaña y los webhooks se registran a mano en el dashboard del servicio. Si necesitás alguna función de la lista, sumala al backlog.

## Alternativa: variable de entorno

También podés definir la clave en el `.env` del panel (útil para provisioning automático):

```bash
ENVIALOSIMPLE_API_KEY=tu-api-key
```

La key configurada desde la UI tiene prioridad sobre la variable de entorno.

## Solución de problemas

| Síntoma | Causa probable |
| --- | --- |
| *"La API key de mailing no está configurada"* al hacer Test | No hay clave guardada ni en la UI ni en `.env`. |
| *"HTTP 400"* en el Test | La clave es inválida o fue revocada. |
| *"Network error contacting the mailing service"* | El servidor no tiene salida a internet o hay un firewall bloqueando la API. |
| Las listas no cargan | Verificá el Test de conexión primero; la misma clave se usa para todos los endpoints. |
| Estado de campaña: dominio no autenticado (SPF/DKIM) | Faltan los registros DNS del dominio remitente. Publicalos y volvé a consultar el estado. |
| Estado de campaña: sin destinatarios | Las listas elegidas no tienen contactos suscriptos. |
| No se pudieron cargar las campañas | Revisá el Test de conexión; verificá que la clave tenga permisos para consultar campañas y que el servicio esté disponible. |
