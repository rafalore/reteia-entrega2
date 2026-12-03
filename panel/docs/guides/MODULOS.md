---
title: Módulos y funciones on/off
description: Activá o desactivá funciones del panel con presets y a tu medida, sin tocar código.
audience: user
tags: [guides, modules, presets, configuracion]
last_verified: 2026-11-12
status: draft
---
# 🧩 Módulos y funciones on/off

Activá o desactivá funciones del panel con presets listos para usar o a tu medida, sin tocar código ni configurar nada que no necesites.

> [!TIP]
> ¿Recién empezás? Usá el [wizard de módulos](/admin/wizard/modules): te hace 2 preguntas (tamaño de empresa y objetivo) y te sugiere el preset ideal, aplicable con un clic. Y si querés entender qué queda siempre activo y cómo crecer de a poco, leé [Servicios mínimos y activación progresiva](/admin/docs/guides/SERVICIOS_MINIMOS.md).

## Qué hace

Reteia es modular: tenés acceso a todo, pero usás solo lo que tu equipo necesita. Las funciones apagadas desaparecen del menú, sus pantallas quedan protegidas y sus tareas automáticas dejan de correr en segundo plano. Nada se pierde: al reactivar un módulo, todo vuelve exactamente como lo dejaste.

## Cuándo usar

- Al incorporar Reteia en tu empresa, para arrancar simple y sumar funciones con el tiempo.
- Para simplificarle la pantalla a tu equipo: ocultá lo que no usan y evitá confusiones.
- Para ahorrar recursos: las funciones apagadas no ejecutan tareas automáticas (sincronizaciones, reportes, etc.).

## Cómo abrirlo

Andá a **Configurar → Módulos** (`/admin/modules`). Necesitás el permiso de administración de módulos (por defecto, rol owner/admin).

## Los presets

Un preset es un punto de partida: enciende o apaga muchas funciones de una sola vez.

| Preset | Para quién | Qué incluye |
|--------|-----------|-------------|
| 🌱 Esencial | Solos o equipos chicos que quieren publicar sin vueltas | Solo el núcleo siempre activo: usuarios, marca, conocimiento, creador con IA, calendario, blog, ayuda y licencia. Todo lo demás queda apagado |
| ⚖️ Estándar | Pymes que quieren atender mensajes y medir resultados | Esencial + bandeja de mensajes, fuentes RSS, reportes, enlaces con seguimiento (UTM), Telegram, Reddit y Twitch |
| 🚀 Avanzado | Equipos de marketing y agencias | Estándar + campañas, tests A/B, carga masiva, escucha social, agentes y flujos automáticos, y webhooks |
| 💎 Total | Enterprise | Todas las funciones disponibles. Ojo: las que vienen apagadas de fábrica (modo agentes autónomos y sus disparadores) siguen apagadas — se activan solo a mano |

> Los detalles de cada preset (lista exacta de funciones) viven en el código (`src/modules.ts`, `PRESETS`); esta tabla es el resumen para usuarios.

> [!IMPORTANT]
> El preset solo aplica al momento de elegirlo. Después podés encender o apagar cualquier función individualmente desde la lista de módulos.

## Apagar o encender una función

1. En `/admin/modules`, encontrá el grupo (Contenido, Analítica, Integraciones, etc.).
2. Marcá o desmarcá la tilde de la función.
3. Guardá. El cambio es inmediato: el menú se actualiza al instante.

> [!WARNING]
> Algunas funciones forman parte del **núcleo** y no se pueden apagar: usuarios y accesos, marca, base de conocimiento, creador de contenido con IA, calendario y publicación, blog del sitio, ayuda y licencia. Son la base mínima para que Reteia funcione.

## Qué pasa al apagar un módulo

- Su entrada desaparece del menú lateral.
- Si alguien entra por URL directa, ve un aviso amigable explicando que la función está desactivada (no un error técnico).
- Sus tareas automáticas dejan de ejecutarse (por ejemplo, la sincronización de feeds RSS o la publicación de advocacy).
- Sus datos quedan guardados: al reactivar, retomás donde estabas.

## Preguntas frecuentes

**¿Pierdo datos si apago un módulo?**
No. Configuración, contenido e historial quedan intactos. Solo se pausan la interfaz y las tareas automáticas.

**¿Puedo activar algo que mi licencia no incluye?**
Esa pregunta quedó obsoleta: el sistema de licencias fue eliminado y todas las funciones están siempre habilitadas. La lista de módulos muestra todo lo disponible.

**¿Cómo vuelvo al estado inicial?**
Aplicá un preset: borra tus ajustes manuales y deja todo como dice el preset elegido.

**¿Hay una forma guiada?**
Sí, el [wizard de módulos](/admin/wizard/modules) te recomienda un preset según tu tamaño de empresa y objetivo.

## Soporte

¿Dudas sobre qué funciones conviene activar? Escribinos por el chat de ayuda del panel o consultá la [guía de inicio rápido](/admin/docs/guides/GETTING_STARTED.md).
