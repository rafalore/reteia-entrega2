---
title: Guía — Estudio de contenido (Content Studio)
description: El Estudio de contenido es una suite de 13 playbooks de especialista para redes sociales (guiones, hooks, captions, calendario, análisis de cuenta, comunidad y más) que genera con cualquier LLM configurado en el panel, con fallback automático entre proveedores. Viene apagado por defecto y sus resultados siempre pasan por la cola de revisión humana antes de publicarse. Vive en la pestaña Estudio del Centro omnicanal y también es accesible como «Carruseles y reels» en Configurar → Inteligencia artificial.
audience: user
tags: [guides, content, studio, estudio, contenido, instagram, playbooks]
last_verified: 2026-11-12
status: verified
---
# Guía — Estudio de contenido (Content Studio)

El **Estudio de contenido** es un equipo de especialistas de IA para tus redes sociales: 13 playbooks (guiones, ganchos, captions, calendario, análisis de cuenta, comunidad y más), cada uno con su propio criterio y reglas de oficio, que generan con **cualquier LLM configurado en el panel**. No importa si usás OpenRouter, Ollama o tu propia API (BYOK): el Estudio delega siempre en el sistema de proveedores del panel y su cadena de fallback automática (OpenRouter → Ollama → lo que tengas activo). Nada está hardcodeado a un proveedor.

> [!TIP]
> El Estudio es un **asistente de redacción, no un piloto automático**: todo lo que genera queda como texto para revisar. La publicación real siempre la dispara una persona desde la cola de revisión.

> [!IMPORTANT]
> **El Estudio NUNCA publica nada solo.** Cada resultado que querés usar se convierte en borrador de la cola de revisión existente (`/admin/review`), donde un humano lo aprueba o lo rechaza antes de que se programe o publique. No hay forma de saltear esa aprobación desde el Estudio.

## Cómo se habilita

El módulo viene **apagado por defecto** (`DEFAULT_OFF`): es opt-in estricto y fail-closed (sin override explícito, no funciona ni entrando a la URL).

1. Andá a **Configurar → Módulos** (`/admin/modules`).
2. Buscá el toggle **"Content Studio (equipo de contenido)"**.
3. Prendelo y guardá.

El Estudio vive en la pestaña **Estudio** del **Centro omnicanal** (**Marketing → Centro omnicanal**, `/admin/omni?tab=estudio`). El item **Configurar → Inteligencia artificial → Carruseles y reels** (`/admin/content-studio`) te lleva directo a esa pestaña. Con el módulo apagado, esa ruta muestra un aviso de "Módulo no activado" con un botón que te lleva a Configurar → Módulos; la pestaña Estudio del Centro omnicanal muestra el mismo aviso con el link a Módulos.

## Las 13 habilidades (playbooks)

Cada habilidad es un especialista con su propio system prompt, reglas de estilo y formato de salida. Los ids son el contrato con el backend (POST `/admin/api/content-studio/run` recibe `skillId`).

| Habilidad | Id | Qué hace |
|---|---|---|
| **Guiones de video** | `guiones` | Guiones listos para grabar videos cortos (Reels, TikTok, Shorts), escena por escena: gancho (0-3s), apuesta, cuerpo con una idea por escena y cierre con un solo CTA. Incluye notas de producción (iluminación, audio, tomas). |
| **Respuestas a comentarios** | `comentarios` | Genera 10 comentarios listos para pegar en publicaciones ajenas del rubro, usando los 9 tipos de comentario que suman visibilidad (dato que falta, caso faltante, desacuerdo respetuoso, extender, pregunta real, el recibo, corrección, reframe, one-liner). 1 a 3 oraciones, tono de par, nunca pitch. |
| **Respuestas a mensajes** | `respuestas` | Prepara respuestas a comentarios y DMs con triage de entrada: **KEYWORD** (respuesta directa), **LEAD** (derivar a privado/canal comercial), **SUBSTANCE** (profundizar), **QUESTION** (responder y anotar como idea de Reel), **SUPPORT** (empatía breve en público + llevar a privado), **NOISE** (no responder o un emoji). |
| **Optimización de perfil** | `perfil` | Audita el perfil con la **rúbrica de 12 ítems sobre 100 puntos** (nombre searchable, primera línea de bio, 3 fijados, link, destacadas, legibilidad del grid, foto, handle, categoría/contacto, actividad reciente, presencia en historias) y devuelve puntaje ítem por ítem, mejoras priorizadas y propuesta de bio completa. |
| **Calendario de publicaciones** | `calendario` | Plan semanal en tabla (día, pilar, formato, idea, CTA) con ritmo de referencia: 4-5 posts por semana con al menos 3 Reels, rotando tipos Proof/Teach/Opinion/Story/Offer (solo 1 de cada 5 es oferta), más la ronda diaria de engagement. |
| **Ideas para viralizar** | `viralidad` | Evaluá una idea con puntaje 1-10, razones, riesgos y una versión potenciada. Criterio duro: un post que supera **3x la mediana de vistas propia de la cuenta** es un outlier — se estudia la fórmula (la estructura) y se replica, nunca el video literal. Sin benchmarks genéricos. |
| **Ganchos (hooks)** | `hooks` | 15 hooks de una línea usando las **26 fórmulas de gancho** portadas del repositorio de técnicas de Instagram (Confesión de costo, Nadie te lo dice, Roba esto, El recibo, etc.). Cada fórmula define plantilla, texto en pantalla (6 palabras o menos) y la trampa a evitar. |
| **Ideas de reels** | `reels` | 5 ideas de Reels con estructura escena a escena (gancho 0-3s → desarrollo → cierre + CTA), texto en pantalla y audio sugerido, siguiendo las reglas de beats: última línea que cierra en loop con el gancho, un solo CTA, primer frame que ya es gancho. |
| **Piezas para el feed** | `feed` | 4 captions completos con estructura **Job A / Job B** (Job A: el Reel ya enganchó y el caption suma una sola pregunta o pedido; Job B: el caption ES el contenido y la línea 1 es el gancho completo). Incluye reglas de carrusel: 6-10 slides, portada de 6 palabras o menos, una idea por slide. Su output se lintea automáticamente con el linter de captions. |
| **Tendencias del rubro** | `tendencias` | 5 adaptaciones de formatos/sonidos en tendencia al rubro de la marca: copiá la FÓRMULA (la estructura que hace que funcione), nunca el video literal. Señal: formato que supera 3x tu mediana propia o que se repite en cuentas ~10 veces tu tamaño. |
| **Engagement y comunidad** | `comunidad` | 5 dinámicas y rituales para convertir seguidores en comunidad (encuestas, desafíos, UGC), con frecuencia y métrica para medir cada una. Incluye las reglas de historias (3-7 frames por día, sticker interactivo alrededor del frame 4) y las reglas anti-slop. |
| **Banco de ideas** | `ideas` | 20 ideas de contenido clasificadas por pilar (EDUCAR, ENTRETENER, VENDER, COMUNIDAD). Si el brief trae material largo (video, artículo, charla), aplica la técnica de **repurpose**: extrae claims, números, historias y errores, y arma un post autónomo por extracto. |
| **Análisis de cuenta** | `analisis` | Diagnóstico de la cuenta basado **exclusivamente en los datos reales disponibles** (si falta un dato, se marca "sin datos", nunca se inventa). Métricas en orden: outlier multiple (vistas/mediana, >3x = señal), alcance de no seguidores, retención a los 3s, envíos/alcance y follows/alcance, con diagnóstico rápido (muchas vistas sin follows = problema de perfil; pocas vistas = problema de gancho). |

> [!NOTE]
> Trazabilidad: estas 13 habilidades cubren las 13 skills del repositorio de técnicas `instagram-agent-skill` (ig-audit, ig-caption, ig-carousel, ig-comment, ig-dm, ig-human, ig-plan, ig-profile, ig-reel, ig-reply, ig-repurpose, ig-story, ig-viral). El mapeo completo está en `COVERED_BY_FEATURES` (src/content-studio.ts). Por ejemplo, `ig-dm` y `ig-reply` quedaron ambas cubiertas por la habilidad **Respuestas a mensajes**, e `ig-human` quedó repartida entre **Engagement y comunidad** (reglas anti-slop) y el linter de captions.

### Sobre los DMs: automatización por ManyChat, no por el panel

Las habilidades **Respuestas a mensajes** y **Engagement y comunidad** generan *texto de respuesta asistida* para que un humano lo revise y envíe. **La automatización real de DMs por palabra clave y el outreach NUNCA se automatizan desde el panel**, por política anti-ToS de Instagram: solo existen con herramientas oficiales o aprobadas (Instagram nativo, ManyChat). El Estudio genera el guion; no envía nada.

## Técnicas incluidas

- **26 fórmulas de gancho** (portadas del repositorio de técnicas de Instagram): cada una con plantilla hablada, texto en pantalla (6 palabras o menos, se lee antes de escucharse), para qué sirve y la trampa que la arruina. Se inyectan en los playbooks de Hooks y Reels.
- **Límite de 5 hashtags** por caption: política efectiva de Meta/Instagram desde dic-2025, aplicada en el playbook de feed y en el linter.
- **Gancho dentro de los primeros 125 caracteres**: es lo que se ve antes del "ver más" de Instagram; el linter marca warning si el inicio no engancha (sin pregunta, número, emoji ni llamado directo).
- **Rúbrica de perfil de 12 ítems / 100 puntos** con pesos deliberados (nombre searchable, primera línea de bio y 3 fijados valen más que la foto), usada por la habilidad Optimización de perfil.
- **Detección de "slop" (texto genérico de IA)**: el linter (`/admin/api/caption-lint`) detecta **42 frases hechas** adaptadas al español rioplatense ("en la era digital", "potencia tu", "al siguiente nivel", "guarda esto para", engagement bait tipo "doble toque si", "comenta si", etc.; el match ignora tildes y mayúsculas). El playbook de comunidad también lista explícitamente qué no escribir. Cada tenant puede sumar sus propios términos slop y apagar la detección pasando `slop: false` al linter.

## Flujo de uso paso a paso

### 1. Correr un playbook

1. Andá a **Marketing → Centro omnicanal** (`/admin/omni`) y tocá la pestaña **Estudio** (o entrá directo desde **Configurar → Inteligencia artificial → Carruseles y reels**, `/admin/content-studio`).
2. Elegí una habilidad de la grilla (por ejemplo, **Ganchos (hooks)**).
3. Opcional: escribí un **brief** de contexto (tema, tono, público, oferta; hasta 4000 caracteres en el formulario, 2000 en la API).
4. Opcional: elegí una **cuenta de Instagram** conectada. El sistema le inyecta a la IA datos reales de esa cuenta: mejores horarios de audiencia, segmentos de edad/género (sin desglose por país, por la regla de cero georreferencia) y métricas de las últimas publicaciones vía Graph API (best-effort: si falla, sigue sin ese bloque).
5. Click en **Generar**. La corrida tiene un timeout de 60 segundos y se persiste siempre en el historial (`content_studio_runs`), completada o fallida.

Además del brief y los datos de cuenta, cada corrida inyecta automáticamente la **voz de marca activa** del tenant (si existe un perfil activo en `/admin/brand-voice`).

### 2. Revisar el resultado

El resultado aparece en la tarjeta **Resultado**. Si la habilidad produce texto publicable (Ganchos y Piezas para el feed), corre automáticamente el **linter de captions** ("Revisión de voz de marca") con advertencias de gancho, hashtags, longitud y slop. El linter nunca bloquea: solo informa.

### 3. Enviar a la cola de revisión

1. Si el resultado te sirve, click en **Pasar a revisión** (o **A borrador** desde el historial).
2. El sistema crea un **borrador** en la cola de revisión existente (`drafts`) y te muestra un link **Ver en revisión** que abre `/admin/review/:id`.
3. El borrador pasa por la **aprobación humana obligatoria** del flujo habitual: alguien lo aprueba, lo pide cambios o lo rechaza. Solo después se puede programar o publicar.

> [!IMPORTANT]
> Repetilo porque es la regla de oro: **el Estudio no publica, no programa y no responde nada por su cuenta**. El único camino del resultado a la calle es borrador → revisión humana → publicación.

### 4. Reutilizar corridas anteriores

La tarjeta **Historial** lista las últimas 20 corridas del tenant con estado (Completado / Falló). Desde cada fila podés **Ver** el resultado, **Reintentar** la habilidad o mandarla **A borrador**.

## Cómo funciona el fallback de LLM

El Estudio no elige proveedor: cada corrida llama a `generateContent()` del sistema de LLMs del panel, que resuelve la **cadena de fallback configurada** (por defecto OpenRouter → Ollama → tu BYOK, en el orden en que tengas activos los proveedores en `/admin/settings`). Si el primario falla o no responde, cae al siguiente automáticamente. El proveedor que efectivamente respondió queda guardado en la corrida (`provider`), así podés auditar cuál generó cada resultado. Si ningún proveedor responde antes de los 60 segundos, la corrida queda marcada como fallida con el error correspondiente.

## Tono y reglas de estilo de todo lo que genera

Todas las habilidades comparten reglas base: español **rioplatense con voseo** ("vos", "tenés", "hacé"), **cero georreferencia** (sin países, ciudades ni provincias: el contenido tiene que servir para cualquier audiencia de habla hispana), sin inventar datos ni cifras, sin metatexto ("Acá tenés...", "Espero que te sirva") y respetando la voz de marca del tenant cuando está activa.

## Solución de problemas

| Síntoma | Posible causa | Solución |
|---|---|---|
| "Módulo no activado" | El toggle `content_studio` está apagado. | Activarlo en **Configurar → Módulos** (`/admin/modules`). |
| La generación tarda y termina en "Falló" | Timeout de 60s, sin créditos en el proveedor primario o ningún LLM configurado. | Revisá los proveedores en **Proveedores de IA** (`/admin/settings/llm`) y el saldo de OpenRouter; el fallback a Ollama/BYOK actúa solo si están activos. |
| El resultado no refleja mi marca | No hay perfil de voz de marca activo. | Creá y activá un perfil en **Configurar → Marca → Voz de marca** (`/admin/brand-voice`). |
| El linter marca muchas frases como slop | El texto salió genérico o el tenant tiene términos propios sumados. | Reescribí con palabras concretas; los términos extra del tenant se configuran en la voz de marca. |
| No aparecen cuentas de Instagram en el selector | No hay cuentas de Instagram conectadas o no son del tenant actual. | Conectá la cuenta desde **Redes sociales → Canales** (ver guía INSTAGRAM_SETUP). |
| El botón "Pasar a revisión" no aparece | La corrida falló (solo las completadas se convierten a borrador). | Reintentá la corrida; si sigue fallando, revisá la configuración de LLM. |

## Véase también

- [BRAND_VOICE](/admin/help/guides/BRAND_VOICE.md) — perfiles de voz de marca que se inyectan en cada corrida.
- [LLM_SETUP](/admin/help/guides/LLM_SETUP.md) — configuración de proveedores de IA y fallback.
- [REVIEW_WORKFLOW](/admin/help/guides/REVIEW_WORKFLOW.md) — flujo de aprobación de borradores por el que pasan todos los resultados.
- [INSTAGRAM_SETUP](/admin/help/guides/INSTAGRAM_SETUP.md) — conexión de la cuenta de Instagram para el contexto real de la cuenta.
- [MODULOS](/admin/help/guides/MODULOS.md) — activación de módulos por tenant.
