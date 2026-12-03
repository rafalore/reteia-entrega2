---
title: Vistas Del Panel
description: Cómo se organizan las pantallas de Reteia, qué ve cada usuario según su rol y cómo moverse por el panel en escritorio y en el celular.
audience: user
tags: [guides, views, vistas, panel]
last_verified: 2026-11-12
status: draft
---

# 🖥️ Vistas del panel

Guía de navegación por las pantallas de Reteia: cómo se organizan, qué ve cada usuario y cómo moverse en escritorio y en el celular.

> [!TIP]
> ¿No encontrás una pantalla? El mapa completo de rutas del panel está en [/admin/docs/guides/ROUTE_MAP.md](/admin/docs/guides/ROUTE_MAP.md).

## Qué hace

Todas las pantallas del panel (dashboards, calendario, bandeja de mensajes, configuración) se generan en el servidor desde un mismo módulo de vistas (`src/views.ts`), con componentes reutilizables. Gracias a eso, la interfaz se adapta a cada usuario: el menú lateral se arma con tus grupos y se filtra con dos reglas antes de mostrarse:

1. **Permisos**: cada entrada del menú pide un permiso; si tu rol no lo tiene, no la ves.
2. **Módulos activos**: las funciones que se prendan o apaguen en **Configurar → Módulos** (`/admin/modules`) muestran u ocultan sus entradas.

> [!NOTE]
> Si tu compañero ve una pantalla que vos no ves, no está rota: seguramente tu rol no tiene el permiso, o el módulo está apagado. Pedile al administrador que lo revise en **Administrar → Roles** o en **Configurar → Módulos**.

## Los grupos del menú lateral

El menú lateral está organizado en grupos con nombre en criollo. Estos son los grupos y sus pantallas principales:

| Grupo | Pantallas principales |
|---|---|
| **Panel** | Panel de control (`/admin`). |
| **Plataforma** | Empresas, Alta de cliente. |
| **Crear** | Generar (te lleva al Centro omnicanal), Posicionamiento en IA, Campañas, Investigar, Alcance en IA, Asesor IA, Generar imagen, Generar video, Audio, Reutilizar. |
| **Marketing** | Casos de éxito, Reteia Mailing, Mailing Studio, Centro omnicanal. |
| **Revisar y publicar** | Revisar, Blog, Carga masiva, Publicar en varias redes, Reciclaje, Embajadores de marca, Galería, Compositor, Evaluaciones. |
| **Ver qué pasó** | Calendario, Publicaciones, Notificaciones. |
| **Redes sociales** | Canales, Panel de redes, Mensajes, Respuestas guardadas, Estado de conexiones, Inteligencia, Escucha social, Reseñas, Fuentes RSS, Kit de lanzamiento, Cuentas de publicidad, Comentarios de publicidad, Publicidad, Competidores, Creadores. |
| **Configurar** | Asistentes guiados, Configuración (el hub), Copias de seguridad, Email, Enlaces de perfil, Módulos, Sitios web, Tutoriales, WordPress, y las subsecciones Inteligencia artificial, Marca, Multimedia, Privacidad y datos, Seguridad. |
| **Operaciones** | Cola de trabajos. |
| **Integraciones** | Automatizaciones, CRM (MCP), HubSpot, Looker Studio, Salesforce, Slack. |
| **Administrar** | Avisos automáticos, Ayuda, Biblioteca de recursos, Créditos, Enlaces de campaña, Estadísticas, Facturación, Hashtags, Reportes, Roles, Tests A/B, Usuarios. |
| **Agentes** | Agentes, Flujos de trabajo, Goals autónomos, Aprobaciones, Monitor de agentes, Auditoría de agentes. |

Algunos grupos tienen subgrupos (por ejemplo **Publicidad** dentro de Redes sociales, o **Marca** dentro de Configurar): se abren con un clic y muestran sus entradas.

## Qué ve cada usuario

El panel no tiene perfiles fijos tipo "Community Manager". Lo que ve cada persona depende de su **rol**, y los roles se arman a medida:

- Los roles base del sistema son **admin**, **editor** y **advocate**.
- Desde **Administrar → Roles** (`/admin/roles`) el administrador puede crear roles nuevos y asignarles permisos finos (ver usuarios, ver analítica, administrar módulos, etc.). Cada permiso tiene nombre de recurso y acción, por ejemplo `system.admin` para acceso total.
- El mismo usuario puede tener más de un rol: le alcanza con que uno de sus roles tenga el permiso para ver la entrada.

## El dashboard no se personaliza a mano

El Panel de control se arma solo: muestra el **Resumen del día** (alertas, cuentas desconectadas, estado de la configuración de IA) y los accesos rápidos de **¿Qué querés hacer hoy?**, según lo que tengas configurado y los permisos de tu rol. No hay botón "Personalizar" ni widgets para arrastrar: si querés cambiar lo que ves, cambiá la configuración o los módulos activos.

## En el celular

- El panel es responsive: las pantallas se adaptan a pantallas chicas.
- El menú lateral se abre con el botón de hamburguesa y se cierra con la **×** o tocando el fondo oscuro.
- El recorrido guiado y los formularios también tienen su versión compacta en pantallas de hasta 768 píxeles de ancho.

## Contraer el menú en escritorio

El botón **◀** de la esquina del menú lateral lo pliega a una barra fina de íconos (modo "rail"). Tu elección queda guardada en el navegador. En modo rail, un clic en el ícono de un grupo despliega el menú completo y abre esa sección.

## Véase también

- [[USERS_AND_ROLES]] — gestión de roles y permisos.
- [[SETTINGS_PANEL]] — el hub de configuración.
- [[ANALYTICS_DASHBOARD]] — métricas.
- [[ROUTE_MAP]] — mapa completo de rutas del panel.
