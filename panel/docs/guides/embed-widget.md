---
title: Widget de chat para tu sitio web
description: Cómo activar y pegar el asistente virtual en cualquier página web para responder consultas de visitantes con tu base de conocimiento.
audience: user
tags: [guides, chat, embed, conocimiento]
last_verified: 2026-11-12
status: draft
---
# 💬 Widget de chat para tu sitio web

Pegá un asistente virtual en tu página web para que responda las consultas de tus visitantes usando la información de tu base de conocimiento.

> [!TIP]
> El widget no rompe tu sitio: si el chat está desactivado o el panel no responde, la página simplemente sigue funcionando (solo se ve un aviso en la consola del navegador, invisible para tus visitantes).

## Qué hace

- Muestra un botón flotante con un ícono de chat, abajo a la derecha de tu sitio.
- Al hacer clic se abre un panel de conversación: el visitante pregunta y el asistente responde **en español, con tuteo y de forma breve**.
- Las respuestas usan **solo la información de tus fuentes de conocimiento** (las que estén en estado `ready`). No inventa precios ni datos.
- Si todavía no cargaste información, saluda y deriva al visitante hacia tu sitio, sin inventar nada.

## Cuándo usar

- Querés atender consultas frecuentes (horarios, precios, zonas de cobertura) sin intervención manual.
- Ya cargaste preguntas y respuestas (o documentos) en tu base de conocimiento.

## Requisitos previos

- El panel actualizado a la versión que incluye este módulo.
- Al menos una fuente de conocimiento en estado **listo** (`ready`) para respuestas con contenido propio (sin eso, el asistente responde un saludo genérico).

## Paso a paso

### 1. Activá el widget

En **App settings** (configuración de la aplicación) creá o editá estas claves:

| Clave | Valor | Para qué sirve |
| --- | --- | --- |
| `embed_chat_enabled` | `true` | Activa el widget y el endpoint del chat. Sin este valor (o con cualquier otro), el widget no funciona. |
| `embed_chat_domains` | `ejemplo.com, midominio.com` | *(Opcional)* Limitá desde qué sitios se puede usar. Dejala vacía para permitir todos. |

> [!NOTE]
> Cualquier valor distinto de `true` en `embed_chat_enabled` deja el chat desactivado. El archivo `/embed.js` sigue respondiendo, pero con un aviso en consola para no romper las páginas que ya lo tienen pegado.

### 2. Pegá el código en tu sitio

Agregá este `<script>` antes del cierre de `</body>` en tu página (funciona en sitios estáticos, WordPress, Astro, etc.):

```html
<script
  src="https://panel.tudominio.com/embed.js"
  data-url="https://panel.tudominio.com"
  data-color="#2563EB"
  data-title="Hablemos"
  data-greeting="¡Hola! ¿En qué te puedo ayudar?"
  async></script>
```

Reemplazá `https://panel.tudominio.com` por la dirección real de tu panel (aparece dos veces: en `src` y en `data-url`).

### 3. Personalizá los atributos (opcional)

| Atributo | Default | Qué cambia |
| --- | --- | --- |
| `data-url` | *(obligatorio)* | Dirección base del panel. De ahí sale el widget y a ahí se envían las preguntas. |
| `data-color` | `#2563EB` | Color del botón, encabezado y burbujas del usuario. Acepta cualquier color CSS. |
| `data-title` | `Chat` | Título que se ve en la barra superior del panel. |
| `data-greeting` | *(vacío)* | Mensaje de bienvenida que el asistente muestra al abrir el chat. |

### 4. Probalo

1. Abrí tu sitio en una ventana de incógnito.
2. Verificá que aparezca el botón flotante abajo a la derecha, con tu color.
3. Hacé clic, escribí una pregunta que esté en tu base de conocimiento (por ejemplo: "¿Cuál es el horario de atención?") y confirmá que responde con esa información.
4. Preguntá algo que **no** esté cargado: el asistente debe admitirlo honestamente y sugerir contactar por el sitio, sin inventar datos.
5. Presioná `ESC` o la ✕ para cerrar el panel.

## Cómo limitar los dominios

Si querés que solo ciertos sitios puedan usar tu chat (por ejemplo, para que nadie copie tu script y consuma tu cuota de IA):

1. En **App settings**, editá `embed_chat_domains` con los dominios separados por coma: `mistio.com, otratienda.com.ar`.
2. Con eso configurado, el panel rechaza (con error 403) las preguntas que lleguen desde cualquier otro dominio.
3. Los subdominios entran solos: si permitís `mistio.com`, también funciona en `app.mistio.com`.

## Solución de problemas

- **No aparece el botón:** revisá que `embed_chat_enabled` sea exactamente `true` y que la consola del navegador (F12) no muestre errores de carga del `embed.js`.
- **Aparece el botón pero no responde:** verificá que `data-url` apunte al panel correcto y que el dominio de tu sitio esté en `embed_chat_domains` (si configuraste la lista).
- **Responde "todavía estoy aprendiendo":** todavía no hay fuentes de conocimiento en estado `ready`. Cargá al menos una pregunta y respuesta en el módulo de conocimiento de marca.
- **Dice que mandé muchos mensajes:** hay un límite de 10 mensajes por minuto por visitante para cuidar el consumo de IA. Esperá un minuto y probá de nuevo.

## Véase también

- [GETTING_STARTED](/admin/docs/guides/GETTING_STARTED.md) — primeros pasos en el panel.
- [AI_AGENTS](/admin/docs/guides/AI_AGENTS.md) — agentes de IA del panel.
