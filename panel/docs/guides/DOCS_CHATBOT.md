---
title: Bot de Ayuda de la Documentación
description: Dónde está el asistente de ayuda del panel, cómo preguntarle, qué hace cuando no sabe cómo responder, y cuáles son sus límites.
audience: user
tags: [guides, ayuda, asistente, chatbot, docs]
last_verified: 2026-11-12
status: verified
---
> [!TIP]
> El asistente responde **solo** con la documentación oficial de Reteia y siempre te deja links para leer más. Si no sabe algo, te lo dice y te acerca a la sección más parecida.

# 🤖 Bot de Ayuda de la Documentación

## 📍 Dónde está

El bot de ayuda es el botón flotante **"¿Necesitás ayuda?"** que aparece abajo a la derecha en **todas las páginas de documentación**:

- Dentro del panel: cualquier página de `/admin/docs` (entrando desde **Ayuda** en el menú o desde `/admin/help`).
- En el sitio público de documentación: cualquier página de `/docs/`.

Al hacer clic en el botón se abre el panel **"Asistente de documentación"**, con un campo para escribir tu pregunta y sugerencias rápidas (chips) para arrancar.

## 💬 Cómo preguntar

1. Abrí el asistente con el botón **"¿Necesitás ayuda?"**.
2. Escribí tu pregunta en lenguaje natural, como se la contarías a una persona (por ejemplo: *"¿cómo configuro el proveedor de IA?"*). También podés tocar una de las sugerencias.
3. Cada respuesta incluye **fuentes citadas**: links que te llevan directo a la sección exacta de la guía correspondiente, para verificar o profundizar.

> [!INFO]
> El asistente se acuerda de lo que hablaste **mientras el panel está abierto**. Si recargás la página, la conversación empieza de cero.

## 🤷 Qué hace cuando no sabe

- **Si la pregunta no es sobre Reteia o su documentación**, responde únicamente: *"Solo puedo ayudarte con la documentación de Reteia."*
- **Si la respuesta no está en la documentación**, te lo dice y te ofrece un link a la sección más cercana.
- **Si el asistente de IA no está disponible** en ese momento, igual te deja las secciones más cercanas de la documentación, cada una con su link **"Leer más →"** para abrirla directo.

## 🔄 Reindexar

El asistente no lee las guías en vivo: trabaja sobre un índice interno de toda la documentación que se construye al **iniciar el panel**. Si la documentación cambió recientemente y las respuestas parecen desactualizadas, el índice se reconstruye solo con el próximo reinicio del panel. Además existe la acción **Reindexar** (`POST /admin/docs/chat/reindex`, solo para administradores) que reconstruye el índice al instante sin reiniciar; hoy no tiene botón en la interfaz, se usa desde herramientas de soporte.

## 👍👎 Feedback

Debajo de cada respuesta hay dos botones: **👍** (me sirvió) y **👎** (no me sirvió). Tu voto queda registrado de forma anónima y nos ayuda a detectar guías que hay que mejorar o explicar mejor.

## ⚠️ Límites

- **Solo responde con la documentación oficial**: no inventa pasos ni da opiniones fuera de las guías.
- **No ejecuta acciones**: no publica, no configura ni cambia nada del panel; para hacer algo tenés que seguir los pasos de la guía que te linkea.
- **Lo que ves depende de dónde estés**: en el sitio público (`/docs/`) solo conoce la documentación marcada como pública; la documentación interna del equipo solo la ve el asistente dentro del panel, con sesión iniciada.
- **No reemplaza al soporte**: si la guía no alcanza, consultá [🛠️ Solución de Problemas](/admin/docs/guides/TROUBLESHOOTING.md) o el canal de soporte de tu proveedor.
