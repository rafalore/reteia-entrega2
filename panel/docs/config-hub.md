---
title: Configuración (Config Hub)
description: Qué es la pantalla /admin/settings-panel "Configuración", sus 7 carpetas, 17 tarjetas, el buscador, el modo Simple/Avanzado, los estados de integración y los interruptores.
audience: public
tags: [configurar, configuración, settings, config-hub, integraciones]
last_verified: 2026-10-21
status: verified
---

# ⚙️ Configuración

> [!INFO]
> Esta guía resume lo esencial. La referencia completa de ajustes está en [[SETTINGS_PANEL]] y las guías de cada integración en `docs/guides/`.

## Qué es

**Configuración** es la pantalla de configuración central del panel. Andá a **Configurar → Configuración** (`/admin/settings-panel`; la ruta vieja `/admin/settings` redirige acá). Desde un solo lugar podés:

- Ver el **estado general** de las integraciones (configurado, pendiente o con error).
- Entrar a cada categoría de ajustes con un clic, organizada en **carpetas**.
- **Activar o pausar integraciones** con interruptores.

![Hub de configuración con sus carpetas y tarjetas](/admin/help-screenshots/settings-panel-hub.png)

> [!NOTE]
> La ruta vieja `/admin/system` ahora redirige a la carpeta **Sistema** del hub (`/admin/settings-panel#hub-sistema`), y `/admin/app-settings` redirige a la sección **Configuración de la app** (`/admin/settings-panel#hub-app-settings`). Si tenés enlaces guardados, seguís llegando bien.

## Para qué sirve

| Cuándo usarlo | Ejemplo |
|---|---|
| Primera instalación | Recorrer cada tarjeta y completar lo pendiente hasta que todo esté en verde. |
| Algo dejó de funcionar | Mirar si la integración aparece en rojo (activa pero incompleta) o apagada. |
| Búsqueda rápida | Escribir "smtp" o "voz de marca" en el buscador en vez de recorrer menús. |

## Las carpetas y sus tarjetas

El hub muestra **7 carpetas** con **17 tarjetas** en total. Cada tarjeta te lleva a su pantalla de configuración:

### Inteligencia artificial

| Tarjeta | A dónde va | Guía de ayuda |
|---|---|---|
| Inteligencia artificial | `/admin/settings/llm` | [[LLM_SETUP]] |

### Canales y publicación

| Tarjeta | A dónde va | Guía de ayuda |
|---|---|---|
| Publicación | `/admin/community` | [[linkedin]] |
| Sitios y publicación web | `/admin/websites` | [[WEBSITES_CONNECTOR]] |
| App de LinkedIn *(avanzada)* | `/admin/settings/linkedin-app` | [[linkedin]] |

### Marca y multimedia

| Tarjeta | A dónde va | Guía de ayuda |
|---|---|---|
| Marca y voz | `/admin/brand` | [[BRAND_SETUP]] |
| Multimedia | `/admin/image-configs` | [[IMAGE_AI_SETUP]] |

### Email y marketing

| Tarjeta | A dónde va | Guía de ayuda |
|---|---|---|
| Email transaccional | `/admin/email-configs` | [[EMAIL_CHANNEL]] |
| Campañas / Reteia Mailing | `/admin/mailing-studio` | [[ENVIALOSIMPLE]] |

### Usuarios y sistema

| Tarjeta | A dónde va | Guía de ayuda |
|---|---|---|
| Usuarios y roles | `/admin/users` | [[USERS_AND_ROLES]] |
| Sistema *(avanzada)* | `/admin/settings-panel#hub-sistema` | [[SECURITY]] |
| Configuración de la app *(avanzada)* | `/admin/settings-panel#hub-app-settings` | [[SECURITY]] |
| Backups | `/admin/backups` | [[BACKUP]] |
| Módulos *(avanzada)* | `/admin/modules` | [[MODULOS]] |
| Analítica | `/admin/analytics` | [[ANALYTICS]] |

### Seguridad y cumplimiento

| Tarjeta | A dónde va | Guía de ayuda |
|---|---|---|
| Seguridad | `/admin/security` | [[SECURITY_SCAN]] |
| Cumplimiento *(avanzada)* | `/admin/gdpr` | [[GDPR_LGPD]] |

### Asistentes

| Tarjeta | A dónde va | Guía de ayuda |
|---|---|---|
| Asistentes de configuración | `/admin/wizards` | [[wizards]] |

> [!TIP]
> Cada tarjeta tiene un enlace **"Ayuda"** que abre la guía correspondiente en una pestaña nueva. No hace falta salir del panel para entender qué configurar.

## Cómo leer el estado de cada tarjeta

Solo las tarjetas con familia de integración (Inteligencia artificial, Email transaccional, Campañas / Reteia Mailing, Multimedia y Publicación) calculan estado y porcentaje de configuración:

- ✅ **Configurado** (verde): todo lo que la categoría necesita ya está activo.
- ⚠️ **Pendiente** (amarillo): falta configurar algo; el porcentaje te dice cuánto falta.
- ❌ **Revisar** (rojo): algo está activo pero incompleto (faltan credenciales). Entrá a la tarjeta y completá lo que falta.

El resto de las tarjetas muestra una píldora neutra **"Sección de configuración"**: no tienen verificación automática porque agrupan pantallas de ajuste en vez de integraciones con credenciales.

## Pasos: configurar una integración

1. Andá a **Configurar → Configuración** (`/admin/settings-panel`).
2. Escribí en el buscador **"Buscar ajuste…"** o elegí la tarjeta de la categoría.
3. Completá los campos que pide (credenciales, claves API, etc.).
4. Guardá y verificá que la tarjeta pase a estado **configurado** (verde).

## Modo Simple y Avanzado

Arriba hay un conmutador **Simple / Avanzado**:

- **Simple** (por defecto): oculta las tarjetas marcadas como avanzadas (**App de LinkedIn**, **Sistema**, **Configuración de la app**, **Módulos** y **Cumplimiento**) para no saturar la vista.
- **Avanzado**: muestra todo. La elección se guarda en tu navegador, es por usuario.

## Interruptores de integraciones

Debajo de la grilla está la sección **Integraciones**: un interruptor por cada configuración de modelo LLM, provider de email y servicio de imagen, video y audio. Al cambiar uno, el panel te lleva a la sección correspondiente para que verifiques el resultado.

> [!WARNING]
> Apagar una integración no borra sus credenciales: solo la pausa. Para quitar datos sensibles, editá la configuración de esa integración directamente.

## Qué se ve según tus permisos

Cada tarjeta se filtra con permisos reales del catálogo RBAC: si tu rol no tiene ninguno de los permisos de una sección, la tarjeta no aparece (fail-closed). Lo mismo aplica al menú lateral **Configurar**, donde los ítems con permiso se ocultan si tu rol no los tiene:

- Con permiso: Backups (`backups.view`), Config general (`settings.view`), Email (`settings.view`), GDPR/LGPD (`gdpr.view`), Prompts y conocimiento (`prompts.view`), Link in Bio (`link_in_bio.view`), Marca y Voz de marca (`brand.view`), Imágenes/Video/Audio (`image.view`/`video.view`/`audio.view`), Guardrails (`security.view`), MCP (`mcp.view`), Sitios web (`websites.view`), Tutoriales (`tutorials.view`) y WordPress (`wordpress.view`).
- Siempre visibles para cualquier usuario autenticado: el hub **Configuración**, **Módulos**, **Seguridad**, **Asistentes** y **Carruseles y reels (Estudio de contenido)**.

## Si algo sale mal

- **La tarjeta aparece en rojo:** la integración está activa pero le faltan credenciales. Entrá a su pantalla y completá lo que falta.
- **La tarjeta no aparece:** tu rol no tiene el permiso de esa sección (o es avanzada y estás en modo Simple). Probá primero en modo **Avanzado**; si sigue sin verse, pedile al administrador que te habilite el permiso ([[USERS_AND_ROLES]]).
- **No encuentro un ajuste con el buscador:** probá en modo **Avanzado** — las tarjetas avanzadas también se ocultan de los resultados en modo Simple.
- **No veo ninguna tarjeta:** "No tenés acceso a ninguna sección de configuración" significa que tu rol no tiene permisos de configuración. Es esperado para perfiles operativos.

## Relacionadas

- [[SETTINGS_PANEL]] — referencia completa de cada ajuste.
- [[EMAIL_CHANNEL]] y [[canales-email]] — configuración de email.
- [[linkedin]] — app de LinkedIn, cuentas y publicación.
- [[wizards]] — wizards guiados de configuración por pasos.
- [[ROUTE_MAP]] — mapa completo de rutas y redirects.
