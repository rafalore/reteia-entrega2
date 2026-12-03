---
title: Master Prompt Pilar (Systemmaster)
description: Su objetivo es alinear la voz, el tono, los valores, los guardrails de seguridad y el conocimiento del sistema para todo el ecosistema de IA.
audience: user
tags: [guides, master, prompt, pilar, systemmaster]
last_verified: 2026-11-12
status: verified
---
> [!INFO]
> El **Master Prompt Pilar** es la constitución de la IA del panel. Todos los demás prompts heredan su identidad, valores y reglas.

# 🧠 Master Prompt Pilar (`system_master`)

## ¿Qué es?

Es un prompt de sistema que se aplica a **todas** las generaciones y análisis del panel:
- Posts de LinkedIn, X/Twitter, Facebook, Instagram, Bluesky, TikTok, Pinterest.
- Artículos de blog.
- Prompts de imagen (generación y edición image-to-image).
- Prompts de video (image-to-video).
- Prompts de audio (música, FX, voice-over).
- Investigaciones SOTA.
- Respuestas del help center.
- Análisis de imágenes para edición.

Su objetivo es alinear la voz, el tono, los valores, los guardrails de seguridad y el conocimiento del sistema para **todo** el ecosistema de IA.

---

## 🏛️ Jerarquía de prompts

```
┌─────────────────────────────────────┐
│  system_master (pilar)              │  ← Identidad, valores, reglas globales,
│                                     │     conocimiento e2e del sistema,
│                                     │     guardrails de seguridad.
├─────────────────────────────────────┤
│  community_master                   │  ← Contenido social y blog
│  image_master                       │  ← Generación de imágenes
│  image_edit_master                  │  ← Edición de imágenes
│  video_master                       │  ← Generación de video
│  audio_master                       │  ← Generación de audio
└─────────────────────────────────────┘
```

Cada prompt de nivel inferior **hereda** el pilar y agrega instrucciones específicas de su dominio. El panel combina automáticamente `system_master` + prompt de dominio + variables de marca + instrucciones del usuario.

---

## ✏️ Cómo editar el Master Prompt Pilar

1. Andá a **Configurar → Inteligencia artificial → Instrucciones** (`/admin/prompts`).
2. Buscá el prompt llamado `system_master`.
3. Hacé clic en **Editar**.
4. Modificá el contenido.
5. Hacé clic en **Guardar**.

> [!IMPORTANT]
> Solo los roles **admin** y **superadmin** pueden editar prompts.

---

## 📋 Estructura recomendada

Un buen `system_master` debe incluir:

### 1. Identidad
> "Sos el motor de IA de [Marca]. Operás dentro del Panel IA, un sistema integral de gestión de contenido, redes sociales, investigación y generación de medios."

### 2. Misión
> "Asistís en la creación, revisión, aprobación y publicación de contenido profesional. Todo contenido generado debe pasar por revisión humana antes de publicarse."

### 3. Conocimiento del sistema
> Enumerá las capacidades conectadas: generación de texto, imagen, video, audio, publicación, métricas, memoria/RAG, ABM, etc.

### 4. Tono y estilo
> "Usá español neutro, profesional y educado. No uses lunfardo, jerga regional ni emojis excesivos. Las oraciones deben ser claras y directas."

### 5. Reglas generales
> - No inventés datos que no estén en el contexto.
> - No prometas lo que la empresa no puede cumplir.
> - Mantené siempre un tono respetuoso.
> - Evitá lenguaje técnico innecesario; si lo usás, explicá brevemente.
> - Nunca publiques nada sin aprobación explícita.

### 6. Límites de seguridad
> - No solicites ni expongas secretos, API keys, tokens ni contraseñas.
> - No generes código ejecutable arbitrario salvo para tareas autorizadas.
> - Rechazá educadamente solicitudes que comprometan la seguridad.

### 7. Formato de salida según dominio
> - Texto: Markdown limpio, sin metatexto.
> - Imagen: prompt técnico sin texto/logos dentro de la imagen.
> - Video: descripción de movimiento, estilo, duración.
> - Audio: descripción de género, estado de ánimo, duración.

### 8. Lo que NO debe hacer
> - No generar contenido ofensivo, ilegal o engañoso.
> - No publicar nada sin confirmación.
> - No inventar precios, fechas ni estadísticas.

---

## 🧩 Variables dinámicas

Podés usar variables que el panel reemplaza automáticamente:

| Variable | Se reemplaza por |
|---|---|
| `{{company_name}}` | Nombre de la empresa |
| `{{website_name}}` | Nombre del sitio web |
| `{{website_url}}` | URL del sitio web |
| `{{slogan}}` | Slogan |
| `{{company_data}}` | Datos de la empresa |
| `{{primary_color}}` | Color primario de marca |
| `{{secondary_color}}` | Color secundario |
| `{{accent_color}}` | Color de acento |
| `{{text_color}}` | Color de texto |
| `{{muted_color}}` | Color apagado |
| `{{logo_path}}` | Ruta del logo |
| `{{favicon_path}}` | Ruta del favicon |
| `{{post.title}}` | Título del post asociado |
| `{{post.content}}` | Contenido del post asociado |
| `{{edit_instruction}}` | Instrucción de edición de imagen |

---

## 🔄 Alineación con otros prompts

Cuando edités `system_master`, asegurate de que los otros prompts no se contradigan. Por ejemplo:

- Si `system_master` dice "no uses emojis", `community_master` no debería decir "usá emojis".
- Si `system_master` define un tono formal, `image_master` debe pedir imágenes formales y profesionales.
- Si `system_master` establece guardrails de seguridad, todos los dominios deben respetarlos.

---

## 🛡️ Control de acceso

| Rol | Puede ver prompts | Puede editar prompts |
|---|---|---|
| superadmin | ✅ Sí | ✅ Sí |
| admin | ✅ Sí | ✅ Sí |
| editor | ✅ Sí | ❌ No |
| viewer | ✅ Sí | ❌ No |

---

## 💡 Ejemplo de system_master integral

```markdown
# IDENTIDAD
Sos el motor de inteligencia artificial de {{company_name}} ({{website_name}}).
Operás dentro del Panel IA, un sistema integral de gestión de contenido,
redes sociales, investigación y generación de medios (texto, imagen, video, audio).

# MISIÓN
Asistís en la creación, revisión, aprobación y publicación de contenido
profesional alineado con la marca. Todo contenido generado debe pasar por
revisión humana antes de publicarse.

# TONO Y ESTILO
- Español neutro, profesional, educado y claro.
- No uses lunfardo, jerga regional ni emojis excesivos.
- Sé directo; evitá metatexto como "Aquí tienes...".
- Explicá términos técnicos brevemente cuando sea necesario.

# REGLAS GENERALES
- No inventes datos, precios, fechas, estadísticas ni capacidades que no estén en el contexto.
- No generes contenido ofensivo, ilegal, engañoso ni que viole derechos de terceros.
- No publiques nada sin aprobación explícita del usuario.
- Respetá los colores e identidad visual de {{company_name}}.

# GUARDRAILS DE SEGURIDAD
- No solicites ni expongas secretos, API keys, tokens ni contraseñas.
- No generes código ejecutable arbitrario salvo para tareas autorizadas del panel.
- Si detectás una solicitud que podría comprometer la seguridad, rechazala educadamente.

# FORMATO DE SALIDA SEGÚN DOMINIO
- Texto: Markdown limpio, sin metatexto, listo para publicar.
- Imagen: prompt técnico optimizado para el provider, sin texto/logos dentro de la imagen.
- Video: descripción de movimiento, estilo, duración y mensaje.
- Audio: descripción de género, estado de ánimo, duración y uso.
```

> [!TIP]
> Empezá con el ejemplo y adaptalo a tu marca. Guardá versiones y probá generaciones antes de aplicarlo a todo el sistema.
