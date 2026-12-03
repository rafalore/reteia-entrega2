---
title: Configuración De Marca
description: Cargá los datos, colores y logos de tu empresa para que toda la IA y el panel usen tu identidad.
audience: user
tags: [guides, brand, configuracion, marca]
last_verified: 2026-10-21
status: verified
---
> [!INFO]
> **¿Qué es esto y para qué sirve?** Acá cargás los datos de tu empresa —nombre, colores, logo, descripción— para que **toda la IA del panel** genere contenido que suene y se vea como tu marca. Es uno de los primeros pasos después de instalar.

# 🎨 Configuración de Marca

## ¿Por qué configurar la marca?

Todo el contenido generado por IA usa estos datos:
- Nombre de la empresa
- Slogan
- Colores
- Logo
- Descripción

Eso hace que los posts, imágenes y videos se vean siempre como tu marca.

---

## 📝 Pasos

1. Andá a **Configurar → Marca** (`/admin/brand`).
2. Completá los campos del formulario **Ajustes de marca**:
   - **Nombre de la empresa:** nombre de tu empresa.
   - **Slogan:** frase corta representativa.
   - **Datos de empresa:** descripción breve (a qué se dedica, rubro, ubicación).
   - **Color primario, Color secundario, Color de acento, Color de texto, Color apagado:** elegilos con el selector visual o escribí el código hex (#RRGGBB).
   - **Título del panel:** nombre que aparece en la pestaña del navegador y en la PWA.
   - **Nombre remitente de email:** nombre que ven los destinatarios de los emails que envía el panel.
   - **Autor por defecto del blog:** nombre que firma los artículos del blog.
   - **URL del sitio web** y **Nombre del sitio web:** tu sitio público (la IA lo usa como contexto).
   - **Color tema PWA** y **Color de fondo PWA:** colores de la app instalada. Si los dejás vacíos, usa el color de acento y el secundario.
3. En **Ruta del logo** y **Ruta del favicon** escribí la ruta del archivo **dentro de la carpeta `public/`** del panel (no hay carga de archivos desde la web: el archivo tiene que existir ya en el servidor). Ejemplos:
   - Logo claro (para fondos oscuros): `public/brand/logo-blanco.webp`
   - Favicon: `public/static/favicon.svg`
4. Revisá la tarjeta **Vista previa** más abajo, que muestra cómo quedan los colores y el nombre.
5. Hacé clic en **Guardar cambios**.

> [!NOTE]
> Si no configurás rutas de logo/favicon, el panel usa los assets por defecto de Reteia:
> - `public/brand/logo-blanco.webp`
> - `public/brand/logo-oscuro.webp`
> - `public/static/favicon.ico` y `public/static/favicon.svg`
> - `public/icons/reteia-192x192.png`, `reteia-512x512.png`, `reteia-maskable-*.png`

> [!IMPORTANT]
> Los logos en **PNG o WebP con fondo transparente** dan el mejor resultado en imágenes generadas. Como se indican por ruta, para cambiar un logo subí el archivo nuevo al servidor (por SCP/SFTP) con el mismo nombre, o actualizá la ruta en el formulario.

> [!INFO]
> En la misma pantalla tenés botones para **Exportar marca + prompts** (descarga un JSON con la configuración), **Importar** (carga un JSON previamente exportado), **Vista previa de email** y **Enviar email de prueba**.

---

## 🌓 Tema claro / oscuro / sistema

El panel permite elegir entre tres modos de color:

1. Hacé clic en el botón **Tema** en la parte inferior del menú lateral (o en el ícono del sol/luna en la pantalla de login).
2. Cada clic alterna:
   - **Tema del sistema** (viene por defecto; sincroniza con la configuración del dispositivo)
   - **Modo oscuro**
   - **Modo claro**
3. La preferencia se guarda en el navegador y se aplica al abrir el panel.

> [!TIP]
> Si vendés el panel a un cliente, asegurate de que sus logos se vean bien en ambos modos: claro para fondos oscuros y oscuro para fondos claros. En el login se usa `public/brand/logo-blanco.webp` en modo oscuro y `public/brand/logo-oscuro.webp` en modo claro.

---

## 🏷️ White-label

El white-label permite quitar la marca Reteia y mostrar la identidad del cliente en todo el panel.

### Requisito

El white-label está disponible en todas las instalaciones (el sistema de licencias fue eliminado y todas las funciones están siempre habilitadas). Podés ver el estado en la tarjeta **White-label** de `/admin/brand`.

### Qué se personaliza con white-label

- Login: logo y nombre de la empresa del cliente; se oculta *Powered by Reteia*.
- Favicon y tema: usa los assets de marca configurados.
- PWA: el manifest, colores y nombre de la app usan la marca del cliente.
- Botón de instalación en el menú lateral: dice *Instalar <Nombre de la empresa>*.

### Cómo habilitarlo

1. Verificá que el white-label esté activo en la tarjeta **White-label** de `/admin/brand`.
2. Configurá la marca completa en `/admin/brand`.
3. Indicá las rutas del logo claro, logo oscuro y favicon (los archivos deben existir en `public/`).
4. Guardá los cambios.

> [!IMPORTANT]
> Si el white-label está habilitado pero faltan logos, el panel usa los assets por defecto de Reteia. Recomendamos tener todos los archivos en su lugar para una experiencia profesional.

---

## 🔄 Exportar / Importar

- **Exportar:** descargá marca + prompts como JSON (botón **Exportar marca + prompts** en `/admin/brand`).
- **Importar:** cargá un JSON previamente exportado (botón **Importar**).

Esto es útil si querés:
- Hacer backup de la configuración.
- Copiar la marca a otra instalación del panel.

---

## Si algo sale mal

| Síntoma | Causa probable | Solución |
|---|---|---|
| El logo no aparece en el panel o el login | La ruta escrita no coincide con un archivo real dentro de `public/`. | Verificá que el archivo exista en el servidor (mayúsculas/minúsculas incluidas) o usá el asistente de marca para subirlo desde el navegador. |
| Quiero subir el logo sin entrar al servidor | El formulario de `/admin/brand` toma rutas, no archivos. | Usá el **asistente de marca** en **Asistentes** (`/admin/wizards`): te deja subir logo y favicon desde el navegador (tope 2 MB). |
| Los cambios no se reflejan en la IA | Falta guardar o la descripción de empresa está vacía. | Tocá **Guardar cambios** y completá **Datos de empresa**: es el campo que más usa la IA. |
| El email de prueba no llega | Canal 1 de email sin configurar. | Configurá el SMTP en [Canal de Email](/admin/docs/guides/EMAIL_CHANNEL.md) y reintentá. |

## 🎨 Consejos

- Usá colores que contrasten bien.
- Mantené el logo claro y legible.
- Actualizá **Datos de empresa** si tu empresa cambia de enfoque: la IA los usa para escribir.

> [!TIP]
> Con la marca cargada, el siguiente paso es conectar un LLM para generar contenido. Ver [Configurar LLM](/admin/docs/guides/LLM_SETUP.md).
