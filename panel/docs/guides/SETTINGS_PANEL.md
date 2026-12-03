---
title: Configuración
description: El hub de configuración (/admin/settings → /admin/settings-panel, "Configuración") es el centro desde el que accedés a todos los ajustes del sistema, con 7 carpetas y 19 tarjetas, estado de cada integración y guía de ayuda incorporada.
audience: user
tags: [guides, settings, panel, configuracion]
last_verified: 2026-11-12
status: verified
---
> [!INFO]
> **¿Qué es esto y para qué sirve?** La pantalla **Configuración** (`/admin/settings`, redirige a `/admin/settings-panel`) es la pantalla principal para ajustar el sistema. En vez de buscar decenas de URLs sueltas, todo lo configurable —IA, canales y publicación, marca y multimedia, email y marketing, usuarios y sistema, seguridad y cumplimiento, y asistentes— está reunido en **7 carpetas con 19 tarjetas**, cada una con su estado y un acceso directo a su guía de ayuda. (Antes se llamaba "Panel de control"; ese nombre quedó para el dashboard `/admin`.)

# ⚙️ Configuración

La pantalla **Configuración** (`/admin/settings`, redirige a `/admin/settings-panel`) es el centro desde el que accedés a todos los ajustes del sistema. En el menú lateral está en **Configurar → Configuración**.

![Panel de configuración](/admin/help-screenshots/settings.png)

## ¿Qué hace esta pantalla?

- Muestra las categorías de configuración como **19 tarjetas clickeables** organizadas en 7 carpetas. Las de integraciones (Inteligencia artificial, Email transaccional, Campañas / Reteia Mailing, Multimedia y Publicación) muestran porcentaje de configuración completada; el resto muestra una píldora informativa.
- Filtra automáticamente las categorías según los permisos de tu usuario (catálogo RBAC real, fail-closed): si no ves alguna, tu rol no tiene acceso.
- Cada tarjeta tiene un link a su **guía de ayuda** para configurarla paso a paso.
- Tiene un buscador y un selector de modo **Simple / Avanzado**: en modo Simple se ocultan las tarjetas avanzadas (App de LinkedIn, Sistema, Configuración de la app, Módulos y Cumplimiento).

## Categorías disponibles

El hub muestra **7 carpetas** con **17 tarjetas** en total, en este orden:

### Inteligencia artificial

| Tarjeta | Qué configurás | Destino | Guía de ayuda |
|---|---|---|---|
| **Inteligencia artificial** | Modelos LLM, prompts y agentes. | `/admin/settings/llm` | `/admin/help/guides/LLM_SETUP.md` |

### Canales y publicación

| Tarjeta | Qué configurás | Destino | Guía de ayuda |
|---|---|---|---|
| **Publicación** | Cuentas sociales y deploy. | `/admin/community` | `/admin/help/linkedin.md` |
| **Sitios y publicación web** | Conectores de sitios y publicación web. | `/admin/websites` | `/admin/help/guides/WEBSITES_CONNECTOR.md` |
| **App de LinkedIn** *(avanzada)* | Client ID y secret de la app de LinkedIn Developers. | `/admin/settings/linkedin-app` | `/admin/help/linkedin.md` |

### Marca y multimedia

| Tarjeta | Qué configurás | Destino | Guía de ayuda |
|---|---|---|---|
| **Marca y voz** | Identidad, voz de marca y conocimiento. | `/admin/brand` | `/admin/help/guides/BRAND_SETUP.md` |
| **Multimedia** | Imágenes, video y audio. | `/admin/image-configs` | `/admin/help/guides/IMAGE_AI_SETUP.md` |

### Email y marketing

| Tarjeta | Qué configurás | Destino | Guía de ayuda |
|---|---|---|---|
| **Email transaccional** | SMTP y canales de envío transaccional. | `/admin/email-configs` | `/admin/help/guides/EMAIL_CHANNEL.md` |
| **Campañas / Reteia Mailing** | Proveedor de campañas masivas y Mailing Studio. | `/admin/mailing-studio` | `/admin/help/guides/ENVIALOSIMPLE.md` |

### Usuarios y sistema

| Tarjeta | Qué configurás | Destino | Guía de ayuda |
|---|---|---|---|
| **Usuarios y roles** | Accesos, roles y permisos. | `/admin/users` | `/admin/help/guides/USERS_AND_ROLES.md` |
| **Sistema** *(avanzada)* | Accesos rápidos y mantenimiento del panel. | `/admin/settings-panel#hub-sistema` | `/admin/help/guides/SECURITY.md` |
| **Configuración de la app** *(avanzada)* | URL del panel, notificaciones y Ollama. | `/admin/settings-panel#hub-app-settings` | `/admin/help/guides/SECURITY.md` |
| **Copias de seguridad** | Copias de seguridad y restauración. | `/admin/backups` | `/admin/help/guides/BACKUP.md` |
| **Módulos** *(avanzada)* | Activá o desactivá funciones del panel. | `/admin/modules` | `/admin/help/guides/MODULOS.md` |
| **Analítica** | KPIs, reportes y alertas. | `/admin/analytics` | `/admin/help/guides/ANALYTICS.md` |

### Seguridad y cumplimiento

| Tarjeta | Qué configurás | Destino | Guía de ayuda |
|---|---|---|---|
| **Seguridad** | Escáner, guardrails y accesos. | `/admin/security` | `/admin/help/guides/SECURITY_SCAN.md` |
| **Cumplimiento** *(avanzada)* | GDPR, retención y exportación de datos. | `/admin/gdpr` | `/admin/help/GDPR_LGPD.md` |

### Asistentes

| Tarjeta | Qué configurás | Destino | Guía de ayuda |
|---|---|---|---|
| **Asistentes de configuración** | Wizards guiados para conectar servicios paso a paso. | `/admin/wizards` | `/admin/help/guides/wizards.md` |

> [!NOTE]
> La ruta vieja `/admin/system` redirige a la tarjeta **Sistema** (`/admin/settings-panel#hub-sistema`) y `/admin/app-settings` redirige a **Configuración de la app** (`/admin/settings-panel#hub-app-settings`). Los enlaces guardados siguen funcionando.

## Cómo leer el estado de cada tarjeta

Cada tarjeta muestra un indicador de estado. Solo las tarjetas con familia de integración (Inteligencia artificial, Email transaccional, Campañas / Reteia Mailing, Multimedia y Publicación) calculan porcentaje:

- ✅ **Configurado** (verde): todo lo que la categoría necesita ya está activo.
- ⚠️ **Pendiente** (amarillo): falta configurar algo; el porcentaje te dice cuánto falta.
- ❌ **Revisar** (rojo): algo está activo pero incompleto (por ejemplo, falta una credencial). Tocá la tarjeta y el propio formulario te muestra qué falta.

Las demás tarjetas muestran una píldora neutra **"Sección de configuración"** porque agrupan pantallas de ajuste en vez de integraciones con credenciales.

## Paso a paso

1. Iniciá sesión y andá a **Configurar → Configuración** (o directo a `/admin/settings`).
2. Elegí la tarjeta de la categoría que querés configurar.
3. Si querés ir guiado, tocá el link de la **guía de ayuda** de esa tarjeta: se abre en una pestaña nueva con los pasos detallados.
4. Completá los campos del formulario de destino y guardá. Verificá el mensaje de éxito o error que aparece arriba del formulario.
5. Volvé al hub con el link **Configuración** del menú lateral o del breadcrumb.

## Si algo sale mal

| Síntoma | Causa probable | Solución |
|---|---|---|
| No veo ninguna tarjeta | Tu rol no tiene permisos de configuración. | Pedile a un administrador que te asigne permisos como `settings.view`, `llm.view`, etc. (`/admin/users`). |
| Me falta una tarjeta que otro usuario sí ve | Tu rol no tiene ese permiso específico, o estás en modo Simple. | Cambiá a modo **Avanzado** con el selector de arriba; si sigue sin aparecer, es un tema de permisos. |
| Una tarjeta muestra error rojo | Hay una integración activa con credenciales faltantes o inválidas. | Entrá a la tarjeta: el formulario marca el campo problemático. Recargá la API key o desactivá lo que no uses. |
| Los cambios no se guardan | Campo obligatorio vacío o permiso `*.edit` faltante. | Revisá los mensajes de error del formulario y confirmá tu rol en `/admin/users`. |
| El buscador no encuentra mi tarjeta | El modo activo la oculta o el término no coincide. | Probá con otra palabra (ej: "smtp" para Email) o pasá a modo Avanzado. |

## Guías relacionadas

- [[LLM_SETUP]] — Configurar proveedores de lenguaje.
- [[BRAND_SETUP]] — Configurar identidad de marca.
- [[EMAIL_CHANNEL]] — Configurar los canales de email.
- [[USERS_AND_ROLES]] — Gestionar equipos y permisos.
- [[SERVER_SETTINGS]] — Ops dashboard y releases.
- [[SLACK_NOTIFICATIONS]] — Alertas a Slack.

→ Volvé al [[INDEX|Índice de guías]].
