---
title: Primeros Pasos
description: Quick Start de 10 minutos — instalación, primer ingreso, conectar una red, generar tu primer post y programarlo.
audience: user
tags: [guides, getting, started, primeros, pasos, quick start]
last_verified: 2026-11-12
status: verified
---
> [!TIP]
> Bienvenido al **Panel IA**. Esta guía es un Quick Start: en unos 10 minutos vas a entrar al panel, conectar tu primera red social, generar tu primer post con IA y programarlo.

# 🌟 Primeros Pasos (Quick Start de 10 minutos)

> [!INFO]
> **¿Qué es esto y para qué sirve?** Esta guía te lleva de la mano en tu primera vez con el panel: entrar, conectar una red social, configurar la IA, generar tu primer post y programarlo para que se publique solo. No necesitás conocimientos técnicos.

![Dashboard del panel](../screenshots/dashboard.png)

## 🎥 Ver en video

Preferís ver el flujo en acción? Tenemos un tutorial grabado con subtítulos en español e inglés:

- [🔗 Quick start completo](../videos/quick-start.mp4) — todo el flujo de principio a fin: entrar, generar, revisar, aprobar y agendar (17 min, subtítulos ES/EN).
- [🔗 Conectar tu primera red social](../videos/connect-social.mp4) — el Paso 3 en detalle, paso a paso (1:36 min, subtítulos ES/EN).

Los subtítulos están en los archivos `.es.vtt` y `.en.vtt` junto a cada video.

## ¿Qué vas a lograr?

Al terminar esta guía vas a tener:

1. ✅ El panel instalado y accesible (o confirmado que ya lo está).
2. ✅ Tu usuario ingresado con doble factor (2FA).
3. ✅ Una red social conectada.
4. ✅ Un modelo de IA configurado.
5. ✅ Tu primer post generado y **programado** para publicarse solo.

> [!INFO]
> Los tiempos son aproximados. Si tu organización ya instaló el panel y te creó un usuario, saltá directo al **Paso 2** y llegás en 5 minutos.

---

## Paso 1 — Instalación (solo si el panel aún no está instalado) · ~4 min

El panel corre en un servidor con **Linux** y se instala con un solo comando. Necesitás acceso por terminal (SSH) a ese servidor.

```bash
cd panel
./install.sh
```

El instalador:

- Instala **Bun** (el motor del panel) si no está.
- Crea la base de datos y el **usuario administrador** inicial (te pide usuario y contraseña).
- Activa el servicio y deja el panel corriendo en el puerto **4322**.

<!-- screenshot: quick-start-install-terminal -->

> [!TIP]
> ¿No tenés acceso al servidor? Pedile a quien administra tu organización que corra `./install.sh` y te cree un usuario. El resto de la guía lo hacés igual desde el navegador. Para instalaciones avanzadas (dominio, HTTPS, nginx) ver [Instalación](/admin/docs/guides/INSTALLATION.md).

Verificá que el panel responda abriendo en tu navegador:

```
http://<IP_DEL_SERVIDOR>:4322/admin
```

---

## Paso 2 — Primer ingreso · ~1 min

![Pantalla de login del panel](../screenshots/admin-login.png)

1. Andá a `http://<IP_DEL_SERVIDOR>:4322/admin` y vas a ver la pantalla de login.
2. Ingresá tu **usuario** y **contraseña**.
3. Si es tu primer ingreso y todavía no configuraste el 2FA, el panel te pide el **código inicial `100104`** en el campo "Código 2FA" para completar el alta.
4. A continuación el panel te pide configurar el **doble factor (2FA)**: escaneá el código QR con tu app de autenticación (Google Authenticator, Authy, etc.) y confirmá con el código que te muestra la app.
5. Desde ese momento, cada login te va a pedir ese código.

> [!WARNING]
> Guardá bien los códigos de respaldo que te da la app al agregar la cuenta. Sin la app y sin códigos de respaldo, el acceso queda bloqueado y otro administrador tiene que restablecerte el 2FA desde `/admin/users` (editar tu usuario → **Seguridad de la cuenta** → **Reiniciar 2FA**).

---

## Paso 3 — Conectá tu primera red social · ~2 min

1. En la barra lateral, entrá a **Redes sociales → Canales** (`/admin/community`). Ahí ves todas las redes en un solo lugar.
2. Elegí la red que quieras conectar y tocá **Conectar**.
3. Completá la autorización: algunas redes (como LinkedIn o Facebook) te llevan a su web para aceptar permisos y te devuelven al panel; otras (como Bluesky) te piden tu usuario y una **contraseña de aplicación** que generás en la configuración de esa red.
4. Cuando volvés, la cuenta aparece en el listado con estado **Conectada**.

![Canales — todas las redes en un solo lugar](../screenshots/community.png)

> [!WARNING]
> LinkedIn, X, Facebook e Instagram requieren que las credenciales de su API estén configuradas en el servidor antes de conectar. Si el botón te da error de cliente o credenciales, avisale a quien instaló el panel. **Bluesky y Mastodon** se conectan solo con tus credenciales de usuario, sin nada extra.

¿Más redes o problemas para conectar? Ver [Cuentas de redes sociales](/admin/docs/guides/SOCIAL_ACCOUNTS.md).

---

## Paso 4 — Configurá un modelo de IA · ~2 min

Sin un modelo de IA el panel no puede generar contenido. Se configura una sola vez:

1. Entrá a **Configurar → Inteligencia artificial → Proveedores de IA** (`/admin/settings/llm`).
2. Si preferís ir guiado, usá el asistente: entrá a **Asistentes guiados** en la barra lateral (`/admin/wizards`) y abrí el asistente **LLM**, que te lleva de la mano: elegí proveedor (OpenRouter, Ollama local, u otro compatible con OpenAI), pegá tu **API key**, tocá **Probar** para confirmar que responde, y guardá.

![Asistentes de configuración — abrí el asistente LLM](../screenshots/panel-wizards.png)

> [!TIP]
> Marcá una configuración como **default** y todas las funciones de IA la van a usar automáticamente. Podés agregar más modelos después y cambiar el default cuando quieras.

Detalle completo en [Configuración de modelos de IA](/admin/docs/guides/LLM_SETUP.md).

---

## Paso 5 — Generá tu primer post · ~2 min

1. En la barra lateral, entrá a **Generar** (`/admin/omni`; la ruta vieja `/admin/generate` redirige acá). Es el **Centro omnicanal**, con tabs: **Seguimiento**, **Crear**, **Estudio**, **Kit de lanzamiento**, **Reutilizar** y **Plantillas**.
2. En el tab **Crear**, completá el brief:
   - **Tema**: de qué querés hablar (ej: "5 mitos sobre tu rubro").
   - **Objetivo** y **Tono**: opcionales, pero mejoran mucho el resultado. En **Opciones avanzadas** podés ajustar keywords, público, longitud y más.
   - **Canales**: elegí dónde publicar. Podés generar **texto e imagen** para cada canal.
3. Tocá **Generar para todos los canales** y esperá unos segundos.
4. Revisá el resultado de cada canal y hacé los ajustes que quieras. Al terminar, el panel te lleva directo a **Borradores omnicanal** (`/admin/omni/drafts`) — los borradores ya quedan guardados ahí; desde esa pantalla pasan a revisión y programación.

![Centro omnicanal — tab Crear](/admin/help-screenshots/omni-crear.png)

---

## Paso 6 — Programá la publicación · ~1 min

1. Entrá a **Revisar** (`/admin/review`) y abrí tu borrador.
2. En la sección **Publicar**, marcá la cuenta que conectaste en el Paso 3.
3. En **¿Cuándo publicar?** elegí **Agendar**, completá **fecha y hora** y tocá **Publicar**. El panel te avisa si el horario coincide con tus mejores horas detectadas.
4. Listo: el post se publica solo a esa hora. Lo ves con estado **Programado** en **Publicaciones** (`/admin/publications`).

![Revisar — aprobá, editá y programá tus borradores](../screenshots/review.png)

> [!IMPORTANT]
> Si elegís **Ahora** en lugar de Agendar, la publicación se envía en el momento. Las publicaciones programadas las procesa el panel automáticamente; no hace falta dejar la ventana abierta.

---

## 🧭 Las secciones del panel (para cuando quieras explorar)

| Sección | Para qué sirve |
|---|---|
| **Panel de control** (`/admin`) | KPIs, estado del sistema y atajos rápidos. |
| **Generar** (`/admin/omni`) | Crear contenido para todas tus redes desde un brief: texto e imagen por canal, kit de lanzamiento y plantillas. |
| **Revisar** (`/admin/review`) | Aprobar, editar, publicar o programar contenido generado. |
| **Publicaciones** (`/admin/publications`) | Historial de todo lo publicado y programado. |
| **Canales** (`/admin/community`) | Conectar y administrar todas las redes en un solo lugar. |
| **Estadísticas** (`/admin/analytics`) | Métricas de todas las redes en un solo lugar. |
| **Configuración** | Modelos de IA, proveedores de imagen/video/audio, marca, usuarios y roles. |
| **Ayuda** (`/admin/help`) | Guías paso a paso, incluida esta. |

---

## 📚 Próximos pasos

- 🎨 [Configurá tu marca](/admin/docs/guides/BRAND_SETUP.md) para que la IA escriba con tu voz y tus colores.
- 🧠 [Profundizá en modelos de IA](/admin/docs/guides/LLM_SETUP.md) (fallbacks, límites, modelos de imagen).
- 🌐 [Conectá el resto de tus redes](/admin/docs/guides/SOCIAL_ACCOUNTS.md) (LinkedIn, Instagram, TikTok, YouTube y más).
- ✍️ [Dominá la generación de contenido](/admin/docs/guides/GENERATE_CONTENT.md) (plantillas, hashtags, hilos, campañas).
- 📅 [Organizá un calendario editorial](/admin/docs/guides/EDITORIAL_CALENDAR.md) para programar semanas enteras de contenido.

---

## ⚠️ Si algo sale mal

| Síntoma | Qué hacer |
|---|---|
| El navegador no abre el panel ( Paso 1 ) | Verificá que estés usando `http://` (no `https://`) y el puerto correcto (`4322`). Si sigue sin abrir, el servicio puede estar detenido: pedile a quien administra el servidor que lo revise (hay pasos en [Solución de Problemas](/admin/docs/guides/TROUBLESHOOTING.md)). |
| Perdiste el código 2FA o la app | Sin la app y sin códigos de respaldo, otro administrador tiene que restablecerte el acceso desde `/admin/users`. Por eso guardamos los códigos de respaldo en el Paso 2. |
| Una red no se conecta ( Paso 3 ) | LinkedIn, X, Facebook e Instagram necesitan credenciales de API configuradas en el servidor — avisale a quien instaló el panel. Bluesky y Mastodon conectan solo con tus credenciales. Detalle en [Cuentas de redes sociales](/admin/docs/guides/SOCIAL_ACCOUNTS.md). |
| "Generar contenido" no responde ( Paso 5 ) | Casi siempre es que falta configurar el modelo de IA ( Paso 4 ) o que la API key es inválida. Volvé a `/admin/settings/llm`, tocá **Probar** en tu configuración y fijate el mensaje. |
| El post programado no se publicó | Mirá **Publicaciones** (`/admin/publications`): el estado te dice si falló y por qué (cuenta desconectada, red caída). Podés reintentar desde ahí. |

¿Seguís trabado? Buscá en todas las guías desde `/admin/docs` o abrí **Ayuda** (`/admin/help`) desde el menú lateral.
