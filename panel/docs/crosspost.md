---
title: Cross-Posting Unificado
description: La pantalla /admin/crosspost permite seleccionar un borrador aprobado y publicarlo en múltiples destinos en una sola acción.
audience: public
tags: [crosspost, cross, posting, unificado]
last_verified: 2026-10-21
status: verified
---
> [!INFO]
> Publicá un mismo contenido en varias redes sociales y sitios web al mismo tiempo, con variantes adaptadas automáticamente.

# 🔄 Cross-posting unificado

La pantalla `/admin/crosspost` permite seleccionar un borrador aprobado y publicarlo en múltiples destinos en una sola acción. También se llega desde el **Centro omnicanal → tab Reutilizar** (`/admin/omni?tab=reutilizar`), que agrupa Crosspost junto a Repurpose y Recycling.

![Tab Reutilizar del Centro omnicanal](/admin/help-screenshots/omni-reutilizar.png)

---

## Requisitos previos

- Tener al menos un borrador con estado **Aprobado**.
- Tener al menos una cuenta de red social configurada y activa, o un sitio web configurado en `/admin/websites`.

---

## Cómo usar

1. Andá a `/admin/crosspost` desde el menú lateral.
2. Seleccioná el **borrador aprobado**.
3. Marcá los **destinos**:
   - LinkedIn personal, página o community.
   - X / Twitter.
   - Facebook página.
   - Instagram.
   - Bluesky.
   - TikTok.
   - Pinterest.
   - Blog de alguno de los sitios web configurados.
4. Hacé clic en **Generar variantes**.
5. El sistema usa IA para crear una versión del contenido adaptada a cada red.
6. Editá las variantes si querés ajustar algo.
7. Hacé clic en **Publicar en todas**.
8. Revisá los resultados por destino.

---

## Características de cada red

| Red | Límite | Estilo |
|---|---|---|
| LinkedIn personal | 1000-1300 caracteres | Profesional, con insight propio |
| LinkedIn página | 1000-1300 caracteres | Institucional |
| LinkedIn community | 1000-1300 caracteres | Conversacional |
| X / Twitter | 280 caracteres | Directo, con gancho |
| Facebook página | 200-500 caracteres | Conversacional, con pregunta/CTA |
| Instagram | 2200 caracteres | Emojis, hashtags, visual |
| Bluesky | 300 caracteres | Breve y conversacional |
| TikTok | 300 caracteres | Caption para video, hashtags |
| Pinterest | Título + descripción | Título llamativo + descripción |
| Blog | Sin límite | Artículo Markdown completo |

---

## Variantes editables

Antes de publicar, cada variante se muestra en un textarea editable. Podés:
- Cambiar el texto.
- Ajustar el título (Pinterest).
- Ver el contador de caracteres y el límite de cada red.

---

## Resultados

Después de publicar, el sistema muestra:
- Qué destinos tuvieron éxito.
- Qué destinos fallaron y por qué.
- Links a las publicaciones cuando la red lo devuelva.

También crea un registro en **Publicaciones** (`/admin/publications`) para cada destino.

---

## Seguridad

- Solo se pueden publicar borradores aprobados.
- Solo se muestran cuentas activas.
- Cada publicación respeta los límites de la red destino.
