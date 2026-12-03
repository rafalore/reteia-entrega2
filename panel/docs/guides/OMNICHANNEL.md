---
title: "Guía: Centro omnicanal (un brief → todos los canales)"
description: Generá contenido para LinkedIn, X, Facebook, Instagram, TikTok, el blog y el email desde un solo brief, con aprobación humana obligatoria y programación centralizada. Incluye las pestañas Seguimiento (la vista por defecto), Crear, Estudio, Kit de lanzamiento, Reutilizar y Plantillas.
audience: user
tags: [guides, omnicanal, brief, redes, blog, email, guia]
last_verified: 2026-10-25
status: verified
---
# 🎯 Guía: Centro omnicanal

El **Centro omnicanal** (**Crear → Centro omnicanal**, `/admin/omni`; la ruta vieja `/admin/generate` redirige acá) te deja crear **un solo brief** y generar con IA el contenido adaptado para cada canal: LinkedIn (perfil y/o página), X/Twitter, Facebook, Instagram, TikTok, el **blog** del sitio y el **email** (Mailing Studio). Vos decidís, con checkboxes, qué se genera por canal, lo revisás todo **antes** de publicar y programás el envío desde un solo lugar.

![Centro omnicanal — tab Crear](/admin/help-screenshots/omni-crear.png)

El centro se organiza en **6 pestañas**:

- **Seguimiento** — la vista por defecto: la lista unificada de todos los borradores omnicanal con su estado en lenguaje humano (borrador, aprobado, programado, publicado, con error y los entregados al Mailing Studio). Sirve para saber qué falta aprobar, qué está en cola y qué falló.
- **Crear** — el brief omnicanal que describe esta guía.
- **Estudio** — el Estudio de contenido (Carruseles y reels): 13 playbooks de especialista para redes. Ver [[CONTENT_STUDIO]]. Si el módulo está apagado, la pestaña muestra un aviso con el link a Configurar → Módulos.
- **Kit de lanzamiento** — copy, banners, hashtags y CTAs de una campaña en varias redes. Ver [[SOCIALCORE_KIT]].
- **Reutilizar** — accesos a Repurpose, Crosspost y Recycling, las herramientas de reutilización de contenido. Ver [[crosspost]].
- **Plantillas** — plantillas de contenido reutilizables: la **biblioteca de plantillas** para crear, editar, clonar y testear prompts por red e industria, y los **escritores IA** (conectores) que viven en Configuración → Proveedores de contenido.

![Centro omnicanal — tab Plantillas](/admin/help-screenshots/omni-plantillas.png)

> [!IMPORTANT]
> La aprobación humana es **obligatoria**: nada se publica sin que vos apruebes cada borrador. El sistema no publica solo.

---

## 1. Qué necesitás antes de empezar

- Al menos un **LLM configurado** (Config. avanzada → Configuración de LLMs).
- Las **cuentas de cada red conectadas** (el hub solo te muestra los canales con cuenta activa, más Blog y Email que siempre están disponibles).
- Para el canal **Email**: Reteia Mailing activo con API key (ver la guía de Reteia Mailing).

## 2. Generar desde un brief

1. Entrá a `/admin/omni`, tocá la pestaña **Crear** y escribí el **brief**: de qué trata la pieza, a quién va dirigida y qué querés lograr (mínimo 10 caracteres).
2. Completá lo opcional si querés afinar: **objetivo** (dar a conocer la marca, interacción, tráfico, conversión o autoridad), **tono**, **audiencia**, **palabras clave**, **CTA** y **link**.
3. **Elegí los canales** con checkboxes y, para cada uno, **qué generar**:
   - Checkboxes **globales**: *Generar texto* e *Generar imagen* aplican a todos los canales tildados.
   - **Override por canal**: cada canal tiene sus propias tilde de texto/imagen; si activás el override, ese canal usa lo suyo y no lo global.
   - Si no tildás nada (ni texto ni imagen en ningún canal), el formulario te avisa antes de enviar.
4. Presioná **Generar para todos los canales**. La IA crea un **borrador por canal**, adaptado al límite de caracteres y al formato de cada red (texto) y con imagen acorde a la red cuando corresponde (los canales con imagen activa la generan por red).

Los borradores quedan agrupados bajo un mismo `group_id`: los ves todos juntos en `/admin/omni/drafts?group=<id>`.

## 3. Revisar y editar cada borrador

En la lista de borradores podés entrar a editar cada pieza (`/admin/omni/drafts/<id>/edit`):

- **Texto**: editable a mano en todo momento. Si el borrador quedó sin texto (imagen-solamente), tenés el botón **Generar texto con IA** para crearlo sin tocar el resto.
- **Imagen**: podés **regenerarla con IA** (botón por borrador), **subirla desde tu equipo** (con límite de tamaño para no saturar el servidor) o dejarla sin imagen.
- Estados del borrador: **borrador → aprobado → programado → publicado**. Si algo falla al publicar, el borrador queda con el error guardado (`publish_error`) para revisar.

> [!NOTE]
> Un borrador con texto vacío **no se puede aprobar**: el sistema te lo marca. La idea es que nada salga al aire vacío o a medias.

## 4. Aprobar y programar

1. Cuando el borrador te gusta, presioná **Aprobar**.
2. Desde la vista de grupo o desde cada borrador, presioná **Programar** y elegí fecha y hora. El borrador pasa a **programado** y entra en la **cola de publicación existente** del panel (mismo pipeline que las publicaciones programadas habituales), que se procesa con el tick programado del sistema.
3. **Reprogramar**: si cambiás de idea, podés cambiar la fecha mientras siga programado.
4. **Eliminar**: si un borrador no va más, se borra sin afectar a los demás del grupo.

## 5. El canal Blog

El canal **Blog** crea un borrador de artículo listo para el flujo de publicación del blog del sitio. Se comporta como cualquier otro borrador: se edita, se aprueba y se agenda. Combinado con el Deploy del sitio (ver guía DEPLOY), el post llega a la web en el próximo deploy.

## 6. El canal Email (Mailing Studio)

El canal **Email** no publica directamente: genera el contenido de la campaña y lo **entrega como borrador al Mailing Studio** (ver la guía de Reteia Mailing, sección Mailing Studio). Desde ahí lo convertís en campaña con test de envío obligatorio, A/B y seguimiento. Así el email siempre pasa por el control de entregabilidad antes de salir.

## 7. Buenas prácticas

- **Un brief, una idea central**: el omnicanal adapta el formato, no reinventa el mensaje. Si querés mensajes distintos por red, generalos por separado.
- **Revisá el límite de caracteres**: X/Twitter tiene 280; el propio editor te avisa si te pasás.
- **Aprobá por grupo**: generá todo, revisá la tanda completa y recién ahí programá. Es más rápido que pieza por pieza.
- **Las imágenes se generan por red**: una imagen vertical para Instagram no es la misma composición que una horizontal para Facebook; la IA ya lo tiene en cuenta.

## Solución de problemas

| Síntoma | Causa probable |
| --- | --- |
| El hub no me muestra un canal | No hay cuenta conectada para esa red (o falta configurarla en su asistente). Blog y Email siempre aparecen. |
| "Elegí al menos un canal para generar" | Enviaste el formulario sin tildar ningún canal. |
| "Elegí al menos texto o imagen para generar" | Tildaste canales pero no tildaste texto ni imagen en ninguno. |
| El borrador quedó con `publish_error` | Falló la publicación en la red (token vencido, cuenta desconectada o error de la API). Revisá la cuenta y reprogramá. |
| El canal Email no aparece entre los programados | Es correcto: el email nunca se agenda desde acá; entra como borrador al Mailing Studio. |
| No aparece el botón Generar texto con IA | Solo aparece en borradores que quedaron sin texto (imagen-solamente). |
