---
title: Generar Contenido
description: 1. Andá a /admin/omni (tab Crear). 2. Escribí el brief, objetivo y tono. 3. Elegí qué generar por canal (texto e imagen). 4. Hacé clic en "Generar para todos los canales". 5. Revisá los borradores omnicanal o la cola clásica de /admin/review.
audience: user
tags: [guides, generate, content, generar, contenido, omnicanal, omni]
last_verified: 2026-11-12
status: verified
---
> [!TIP]
> Esta es la función principal del panel. La IA escribe el contenido basándose en tu marca, el brief y el contexto por canal.

# 📝 Generar Contenido

La generación de contenido vive en el **Centro omnicanal** (`/admin/omni`, tab **Crear**). La ruta vieja `/admin/generate` redirige acá.

![Centro omnicanal — tab Crear](/admin/help-screenshots/omni-crear.png)

## ✍️ Paso a paso

1. Andá a **Crear → Centro omnicanal** (`/admin/omni`).
2. Escribí el **brief**: la idea, la oferta o el tema. Cuanto más contexto des, mejor adaptación por canal.
3. Elegí el **objetivo** (dar a conocer la marca, generar interacción, llevar tráfico al sitio, convertir, posicionar autoridad) y el **tono**.
4. En **Opciones avanzadas** (opcional) completá:
   - **Audiencia** (ej.: dueños de PyMEs de tecnología).
   - **Keywords** separadas por coma.
   - **CTA** y **link** para la acción que querés que haga la gente.
   - **Nivel de creatividad** (preciso 0.3, balanceado 0.7, creativo 0.9).
   - **Verificar repetición de temas** antes de generar (activado por defecto).
   - **Modo hilo para X** (serie de 3 a 10 posts conectados en vez de uno).
5. En **¿Qué generamos por canal?** elegí los canales y, para cada uno, si generás **texto**, **imagen** o ambos. El ajuste es global y hereda por canal; si cambiás uno, se personaliza solo ese.
6. Hacé clic en **Generar para todos los canales**.

## 📡 Canales soportados

El centro genera contenido adaptado a **8 canales**: LinkedIn (perfil), LinkedIn (página), X / Twitter, Facebook, Instagram, TikTok, Blog y Email (Mailing Studio). Blog y Email siempre están disponibles; las redes sociales necesitan su cuenta conectada (se ve el estado en la sección **Estado de conectores** de la misma pantalla y se conectan desde [[linkedin|Canales]]).

> [!INFO]
> Los límites de caracteres siguen cada red: X 280, LinkedIn 3000, Instagram y TikTok 2200.

## 📦 Qué pasa después de generar

- Cada canal queda como **borrador omnicanal**: lo ves en **Ver borradores omnicanal** (`/admin/omni/drafts`), donde podés editar el texto, ajustar la imagen, aprobar o programar.
- Si usaste el **modo hilo para X**, ese hilo va a la cola de revisión clásica (`/admin/review`).

> [!TIP]
> Si el sistema detecta temas similares publicados recientemente, te avisa con ángulos sugeridos antes de generar. Podés generar igual confirmando la advertencia.

---

## ✅ Editar y aprobar

1. Andá a `/admin/omni/drafts` (borradores omnicanal) o a `/admin/review` (cola clásica, incluye hilos de X).
2. Abrí el borrador.
3. Editá el texto si es necesario.
4. Aprobalo o solicitá cambios según tu rol (ver [/admin/docs/guides/REVIEW_WORKFLOW.md](/admin/docs/guides/REVIEW_WORKFLOW.md)).

> [!WARNING]
> Si tu rol es **editor**, no podés aprobar definitivamente: tu revisión queda marcada y un **admin** debe aprobar el borrador para habilitar la publicación.

---

## 💡 Consejos

- Cuanto más específicas sean las keywords y la audiencia, mejor será el contenido.
- Usá el prompt maestro de marca en `/admin/prompts` para controlar la voz de todos los contenidos.
- No uses lunfardo. Mantené un tono profesional y educado.

## Guías relacionadas

- [[SOCIALCORE_KIT]] — Kit de lanzamiento para campañas en múltiples redes (tab **Kit de lanzamiento** del mismo centro).
- [[crosspost]] — Reutilizar contenido y publicar en varias cuentas a la vez (tab **Reutilizar**).
- [/admin/docs/guides/GENERATE_IMAGE.md](/admin/docs/guides/GENERATE_IMAGE.md) — Generar imágenes e imágenes hero.
- [/admin/docs/guides/REVIEW_WORKFLOW.md](/admin/docs/guides/REVIEW_WORKFLOW.md) — Revisión y aprobación.
- [/admin/docs/guides/PUBLISH_CONTENT.md](/admin/docs/guides/PUBLISH_CONTENT.md) — Publicar contenido aprobado.
- [/admin/docs/guides/EDITORIAL_CALENDAR.md](/admin/docs/guides/EDITORIAL_CALENDAR.md) — Organizar las publicaciones programadas.
