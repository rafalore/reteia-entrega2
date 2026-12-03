---
title: Configurar LLM
description: Conectá el modelo de lenguaje (LLM) que escribe el contenido: OpenRouter, Ollama local, OpenAI o Groq.
audience: user
tags: [guides, llm, configurar]
last_verified: 2026-11-12
status: verified
---
> [!INFO]
> **¿Qué es esto y para qué sirve?** El **modelo de lenguaje (LLM)** es la inteligencia artificial que escribe los posts, artículos y textos del panel. Esta guía te muestra cómo conectarlo: podés usar uno local gratis con Ollama o servicios en la nube como OpenRouter, OpenAI o Groq.

# 🧠 Configurar LLM

![Configuración de LLM en el panel](/admin/help-screenshots/docs-llm-setup.png)

> [!NOTE]
> La captura anterior muestra el menú anterior a la actualización de octubre; la pantalla actual está en **Configurar → Inteligencia artificial → Proveedores de IA** (`/admin/settings/llm`). Recaptura pendiente (CW-202).

## ¿Qué es un LLM?

Es la inteligencia artificial que escribe los posts, artículos y prompts. El panel puede usar varios a la vez y hacer **fallback** automático si uno falla.

---

## 🖱️ Dónde se configura

1. Andá al menú **Configurar → Inteligencia artificial → Proveedores de IA** (`/admin/settings/llm`).
2. El formulario **Nueva configuración** está en la misma pantalla: no hay que crear nada antes, directamente completá los campos y guardá.

---

## ☁️ Opción A — OpenRouter (recomendado para empezar)

OpenRouter permite usar modelos de OpenAI, Anthropic, Google, Meta y más con una sola API key. Tiene modelos gratis y de pago.

### 1. Obtener API key
1. Andá a 👉 [openrouter.ai/keys](https://openrouter.ai/keys)
2. Creá una cuenta o ingresá.
3. Hacé clic en **Create Key**.
4. Copiá la key (empieza con `sk-or-...`).

> [!TIP]
> En la sección **Models** podés ver cuáles son gratis (`:free`) y cuáles de pago.

### 2. Agregar al panel
1. En **Proveedores de IA** (`/admin/settings/llm`), completá el formulario **Nueva configuración**:
   - **Proveedor:** `openrouter`
   - **Nombre para reconocerla:** `OpenRouter - Gemini Flash` (o el que prefieras)
   - **Modelo:** `google/gemini-2.0-flash-exp:free` (o el que prefieras; podés escribirlo o usar el desplegable)
   - **Clave de API:** pegá tu `sk-or-...` (está en *Opciones avanzadas*)
2. Desplegá **Opciones avanzadas** para verificar la **Dirección del servidor**: `https://openrouter.ai/api/v1` (la completa el panel según el proveedor; solo hace falta cambiarla si usás un servidor propio).
   - **Creatividad (temperatura):** `0.7`
   - **Extensión máxima de respuesta (max tokens):** `2000`
3. Hacé clic en **Crear configuración**.
4. En la tabla **Configuraciones guardadas**, usá el botón **Test** de esa fila para probar la conexión.

> [!WARNING]
> Si la prueba falla, verificá que la key sea correcta y que tengas crédito o estés usando un modelo gratis.

---

## 🖥️ Opción B — Ollama (local y gratis)

Ollama corre modelos en tu propio servidor. No pagás por token pero necesitás hardware suficiente.

### Requisitos
- Ollama instalado en otra máquina o LXC de la misma red.
- Al menos un modelo descargado (ej. `llama3`, `mistral`, `qwen2`).

### 1. Instalar Ollama (en el otro servidor)
```bash
curl -fsSL https://ollama.com/install.sh | sh
ollama pull llama3
ollama serve
```

> [!INFO]
> Sitio oficial: [ollama.com](https://ollama.com)

### 2. Obtener la IP del servidor Ollama
```bash
hostname -I
```
Vas a ver algo como `203.0.113.10` (es un ejemplo: usá la IP que te aparezca a vos). Esa es la IP que usás.

### 3. Agregar al panel
1. En **Proveedores de IA** (`/admin/settings/llm`):
   - **Proveedor:** `ollama`
   - **Nombre para reconocerla:** `Ollama Local`
   - **Modelo:** `llama3`
2. Desplegá **Opciones avanzadas**:
   - **Dirección del servidor (endpoint):** `http://<ip-del-servidor-ollama>:11434` (reemplazá `<ip-del-servidor-ollama>` por la IP que obtuviste en el paso anterior)
   - **Clave de API:** dejar vacío
   - Tildá **Servidor local / privado** — así el panel lo reserva para el modo privacidad y no gasta en la nube.
3. Hacé clic en **↻ Cargar modelos** para ver los modelos disponibles de ese servidor, **Crear configuración** y **Test** para probar.

---

## 🔷 Opción C — OpenAI

1. Andá a 👉 [platform.openai.com/api-keys](https://platform.openai.com/api-keys)
2. Creá una key.
3. En el panel:
   - **Proveedor:** `openai`
   - **Clave de API:** tu key
   - **Modelo:** `gpt-4o` o `gpt-3.5-turbo`

---

## ⚡ Opción D — Groq (muy rápido)

1. Andá a 👉 [console.groq.com/keys](https://console.groq.com/keys)
2. Creá una key.
3. En el panel:
   - **Proveedor:** `groq`
   - **Clave de API:** tu key
   - **Modelo:** `openai/gpt-oss-120b` (o `openai/gpt-oss-20b`, más rápido). El botón **↻ Cargar modelos** te muestra los disponibles en tu cuenta.

---

## ⭐ Configuración principal (default)

Para que un LLM se use por defecto tenés dos opciones:
- Al crearla/editarla, tildá **Usarla como configuración principal (default)**; o
- En la tabla **Configuraciones guardadas**, clic en el botón **Default** de esa fila.

La configuración default aparece arriba de todo como **Default global**.

## 🔄 Fallback automático

En la tabla, usá las flechas **↑ ↓** para ordenar las configuraciones. Si la primera falla, el panel prueba la segunda, y así sucesivamente.

> [!TIP]
> Recomendamos tener al menos 2 configuraciones activas: una principal y una de respaldo.

> [!INFO]
> Las configuraciones se pueden activar/desactivar con el botón **Activar / Desactivar**, editar con **Editar** y eliminar con **Eliminar**, todo desde la misma tabla.

### ⏳ Carrusel con recuperación automática (cooldown)

Cuando un proveedor responde con **error 429** (límite de uso / cuota alcanzada), el panel lo pone *"En recuperación"*: lo salta automáticamente y sigue con el siguiente de la cadena. Pasado el tiempo de pausa (configurable en **Opciones avanzadas → Pausa ante límite alcanzado**, 5 minutos por defecto), el proveedor vuelve a usarse solo, sin intervención.

- Mientras un proveedor está en recuperación, la tabla lo muestra con el badge **"En recuperación (Xm Ys)"** junto a su estado.
- Si **todos** los proveedores están en recuperación a la vez, el panel usa el que tenga **menor espera restante** y sigue la cadena de fallback normal.
- Los errores genéricos (por ejemplo HTTP 500) **no** disparan la pausa: el proveedor se reintenta normalmente.

> [!TIP]
> Si ves un proveedor "En recuperación" seguido, conviene sumar una segunda configuración de respaldo para que el panel siga trabajando mientras tanto.

---

## ⚙️ Opciones avanzadas del router

Cada configuración LLM tiene campos adicionales (en el panel desplegable **Opciones avanzadas**) para controlar el comportamiento del router cloud-first:

| Campo | Qué hace | Valor recomendado |
|---|---|---|
| **Tiempo máximo de espera (milisegundos)** | Cuánto espera a la IA antes de dar la generación por fallada. | `30000` (30 segundos) |
| **Reintentos automáticos** | Cuántas veces reintenta el mismo proveedor antes de pasar al siguiente. | `1` |
| **Gasto máximo en USD (opcional)** | Tope de gasto aproximado para esa configuración. Superado, el router la salta. | Dejar vacío si no querés límite. |
| **Pausa ante límite alcanzado (milisegundos)** | Cuánto queda "en recuperación" el proveedor tras un error 429 de límite/cuota. | `300000` (5 minutos). |
| **Servidor local / privado** | Si está marcado, el proveedor se usa solo en modo `privacy_mode` y se saltea en el modo cloud-first normal. | Tildar para Ollama local. |
| **Contexto estable de marca (prefijo)** | Texto largo que no cambia entre llamadas (instrucciones de rol + datos de la marca). Se antepone al system prompt de cada llamada de ese proveedor; como el prefijo se repite, el servidor lo cachea y baja costo y latencia (patrón CAG). | Pegá tu brief de marca completo, o dejalo vacío para no usarlo. Si ya tiene contenido, borrarlo y guardar lo quita. |
| **Mantener modelo en memoria (segundos)** | Solo proveedores locales (Ollama): cuántos segundos queda el modelo cargado en memoria después de cada llamada. | `-1` = siempre cargado (más rápido, pero consume RAM de forma permanente). Para volver al comportamiento por defecto después de guardar un valor, poné `0`. En la nube se ignora. |

### Modo privacidad (`privacy_mode`)

Cuando una llamada al router solicita `privacy_mode=true`, el sistema usa **solo** proveedores marcados como *Servidor local / privado* (por ejemplo, Ollama). Es equivalente a enviar el header `X-Ollama-No-Cloud-Fallback`. Si no hay proveedores locales activos, la llamada falla.

### Orden y preferencia

- El router ordena por el campo **Orden** (sort_order) de menor a mayor; lo ajustás con las flechas **↑ ↓** de la tabla.
- Si se pasan `preferred_providers`, esos nombres se prueban primero, respetando su orden relativo.
- El contador `fallback_count` indica cuántos proveedores se intentaron antes del éxito.

### Costos

El cálculo de costo es una estimación *best-effort* basada en la longitud del prompt y `max_tokens`, usando precios aproximados por modelo. No reemplaza la facturación del proveedor; sirve como freno de seguridad contra gastos inesperados.

---

## 📝 Uso de Ollama para documentación, traducción y escritura

El panel detecta automáticamente el tipo de tarea a partir del prompt y aplica un *system prompt* específico para mantener la calidad:

| Tarea detectada | System prompt aplicado | Modelo preferido automáticamente |
|---|---|---|
| Documentación en español | `doc_es` | El mejor modelo local para doc disponible (`comway-fast`, `qwen`, `comway-fallback`, `llama3.1`, `mistral`) |
| Documentación en inglés | `doc_en` | Idem |
| Traducción ES → EN | `translate_es_en` | Idem |
| Traducción EN → ES | `translate_en_es` | Idem |
| Copywriting en español | `copy_es` | Idem |
| Copywriting en inglés | `copy_en` | Idem |
| Tareas generales (posts, investigación) | master prompt del sistema | Configuración default o proveedor cloud |

> [!TIP]
> El panel **no hardcodea** `comway-fast`: detecta la tarea y, si tenés una config activa con un modelo local adecuado para doc (`comway-fast`, `qwen`, `comway-fallback`, `llama3.1`, `mistral`), la usa como preferida. Si no, sigue el orden normal de configs.
>
> Las pruebas internas muestran que, para doc/escritura técnica con prompts estrictos, `comway-fast` (Qwen 2.5 7B) es el más obediente y genera menos metatexto. Para posts creativos o investigación compleja, `comway-default`, `comway-fallback` o proveedores cloud suelen dar mejor calidad.
>
> Si querés forzar el idioma o el tono, incluí palabras clave en el prompt como *"guía de usuario"*, *"traducí al inglés"* o *"email de onboarding"*.

### Qué hace el post-proceso

Después de recibir la respuesta del modelo, el panel limpia automáticamente:

- Frases de metatexto como *"Aquí tienes"*, *"Espero que te sirva"*, *"Here is"*.
- Emojis (a través del system prompt).
- Comillas envolventes que algunos modelos agregan.

Esto hace que Ollama local sea productivo para textos técnicos sin intervención manual.

---

## Si algo sale mal

| Síntoma | Causa probable | Solución |
|---|---|---|
| El botón **Test** falla con OpenRouter | Key incorrecta, sin crédito, o modelo de pago sin saldo. | Verificá la key en [openrouter.ai/keys](https://openrouter.ai/keys) y probá con un modelo `:free`. |
| **Test** falla con Ollama | El servidor Ollama no es visible desde el panel (red, firewall o no está corriendo). | Verificá que `http://<ip-del-servidor-ollama>:11434` responda desde el servidor del panel y que `ollama serve` esté activo. |
| **Cargar modelos** no devuelve nada | Endpoint incorrecto o firewall bloqueando la llamada. | Revisá la *Dirección del servidor* en Opciones avanzadas (puerto `11434` por default). |
| La generación tarda y termina en error | Timeout corto para un modelo lento o servidor saturado. | Subí el *Tiempo máximo de espera* (recomendado: 30000 ms) o usá un modelo más liviano. |
| Una configuración no se usa nunca | No es la default, está ordenada abajo o está desactivada. | Marcala como default con el botón **Default** o subila con las flechas **↑ ↓**. |

> [!TIP]
> Con el LLM listo, completá la identidad de tu empresa en [Configuración de Marca](/admin/docs/guides/BRAND_SETUP.md) para que el contenido suene a tu negocio.
