---
title: Kit de lanzamiento
description: Generá con IA el copy, banners, hashtags y llamados a la acción de una campaña de lanzamiento desde el Centro omnicanal (tab Kit de lanzamiento), listos para copiar, descargar o mandar a revisión.
audience: user
tags: [marketing, campañas, generación-de-contenido, redes, omnicanal, omni]
last_verified: 2026-10-21
status: verified
---

# 🚀 Kit de lanzamiento

El **Kit de lanzamiento** (`/admin/omni?tab=kit`, tab del **Centro omnicanal**; la ruta vieja `/admin/socialcore-kit` redirige acá) crea con un solo clic todo el material de una campaña de lanzamiento: el texto de cada red (copy), un banner con la identidad de tu marca, hashtags sugeridos y llamados a la acción (CTAs). Pensado para anunciar algo grande (un producto nuevo, una apertura, un evento) sin redactar red por red.

![Kit de lanzamiento — tab del Centro omnicanal](/admin/help-screenshots/omni-kit.png)

## Para qué sirve

- Generás los assets de la campaña para varias redes en una sola corrida.
- El texto respeta el formato de cada red: por ejemplo, LinkedIn con 150–250 palabras, X / Twitter con máximo 280 caracteres, Instagram con líneas cortas y bloque de hashtags.
- Los banners se generan con los colores de tu marca y en el tamaño que pide cada red, y quedan registrados en la biblioteca de medios para reutilizarlos.
- Cada corrida se guarda como **campaña** con su estado, y podés volver a verla cuando quieras desde "Campañas recientes".

## Cómo usarlo

1. Andá a **Crear → Centro omnicanal** (`/admin/omni`) y elegí el tab **Kit de lanzamiento** (o directamente `/admin/omni?tab=kit`).
2. En la tarjeta **Nuevo kit** completá:
   - **Tema / ángulo de lanzamiento**: describí en pocas líneas qué estás lanzando (por ejemplo: "Reteia está en vivo — suite de IA social para agencias"). Es obligatorio.
   - **Redes sociales**: marcá al menos una casilla. Opciones: LinkedIn, X / Twitter, Facebook, Instagram, Bluesky, TikTok, Pinterest, Google Business, YouTube y Threads.
   - **Tipos de asset**: marcá al menos uno entre **copy** (texto del post), **image** (banner), **hashtags** y **cta** (llamados a la acción).
3. Tocá **Generar kit**. La generación tarda unos minutos porque produce un asset por cada combinación de red y tipo que elegiste.
4. Al terminar, la pantalla muestra **Resultados del kit #N** con una sección por red:
   - **Copy** — el texto listo, con botón **Copiar**.
   - **Banner** — la imagen generada, con botón **Descargar** y vista previa. Si una imagen falló, verás "No se pudo generar la imagen".
   - **CTAs** — tres llamados a la acción cortos, con botón **Copiar**.
   - **Hashtags** — el bloque de hashtags, con botón **Copiar**.
5. Cuando el kit te cierra, usá **Enviar copies a la cola de revisión**: crea un borrador en la cola clásica de revisión (`/admin/review`) por cada copy del kit, con sus hashtags, CTAs y banner, para aprobar y publicar con el flujo habitual.
6. Para revisar un kit anterior, andá a **Campañas recientes** y tocá **Ver** en la fila correspondiente.

## Consejos

> [!TIP] 💡
> **Sé específico con el tema.** Cuanto más contexto le des (a qué público va, qué diferencia al lanzamiento, qué querés que haga la gente), mejores textos salen. El tema es lo único que la IA recibe para escribir.

> [!TIP] 💡
> **Generá de a poco si tenés prisa.** Cada red y cada tipo de asset es una generación aparte: 4 redes × 4 tipos = 16 piezas. Si querés resultados rápidos, marcá copy + hashtags primero y las imágenes después.

> [!TIP] 💡
> **El tono lo define tu marca.** El kit usa el prompt maestro `socialcore_kit_master` y la voz de tu marca configurada en el panel. Si querés otro estilo, ajustalo antes en [[MASTER_PROMPT]] o en [[BRAND_SETUP]].

## Problemas comunes

> [!WARNING] ⚠️
> **"El tema de lanzamiento es obligatorio."** — Enviaste el formulario sin texto en el tema. Escribí el ángulo de la campaña y volvé a intentar.

> [!WARNING] ⚠️
> **"Seleccioná al menos una red social." / "Seleccioná al menos un tipo de asset."** — Falta marcar alguna casilla en Redes sociales o en Tipos de asset. Marcá al menos una en cada grupo.

> [!WARNING] ⚠️
> **"No se pudo generar el kit de contenido. Probá de nuevo en unos minutos."** — La IA no respondió a tiempo o falló. Esperá unos minutos y tocá **Generar kit** otra vez; la campaña anterior no se pierde.

> [!WARNING] ⚠️
> **Alguna sección de resultados aparece vacía o dice "No se pudo generar la imagen."** — Ese asset puntual falló (por ejemplo, el generador de imágenes no está configurado). El resto del kit está bien: regenerá solo lo que falta con un nuevo kit con el mismo tema, o generá la imagen desde [[GENERATE_IMAGE]].

> [!WARNING] ⚠️
> **El botón Copiar no responde.** El panel usa un portapapeles con respaldo automático que funciona incluso sin foco o sin HTTPS, así que es raro que falle. Si tu navegador lo bloquea igual, seleccioná el texto manualmente y copialo con Ctrl+C.

## Guías relacionadas

- [[CAMPAIGNS]] — Organizar las publicaciones en campañas.
- [[GENERATE_CONTENT]] — El tab Crear del mismo Centro omnicanal.
- [[GENERATE_IMAGE]] — Generar o retocar las imágenes del kit.
- [[BRAND_SETUP]] — Colores y datos de marca que usa el kit.
- [[MASTER_PROMPT]] — Ajustar el estilo de los textos generados.

→ Volvé al [[INDEX|Índice de guías]].
