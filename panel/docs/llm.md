---
title: Configurar LLM
description: Configuración de LLM en el panel
audience: public
tags: [llm, configurar]
last_verified: 2026-10-21
status: verified
---
> [!INFO]
> Esta guía te muestra cómo conectar el **modelo de lenguaje (LLM)** que escribe el contenido. Podés usar uno local gratis con Ollama o servicios en la nube como OpenRouter, OpenAI o Groq.

# 🧠 Configurar LLM

![Configuración de LLM en el panel](/admin/help-screenshots/settings.png)

## ¿Qué es un LLM?

Es la inteligencia artificial que escribe los posts, artículos y prompts. El panel puede usar varios a la vez y hacer **fallback** automático si uno falla.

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
1. Andá a `/admin/settings`.
2. Hacé clic en **➕ Agregar LLM**.
3. Completá:
   - **Proveedor:** `openrouter`
   - **Nombre:** `OpenRouter - Gemini Flash`
   - **Endpoint:** `https://openrouter.ai/api/v1`
   - **API Key:** pegá tu `sk-or-...`
   - **Modelo:** `google/gemini-2.0-flash-exp:free` (o el que prefieras)
   - **Temperatura:** `0.7`
   - **Max tokens:** `2000`
4. Hacé clic en **💾 Guardar**.
5. Hacé clic en **🧪 Probar conexión**.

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
Vas a ver algo como `192.168.1.45`. Esa es la IP que usás.

### 3. Agregar al panel
1. Andá a `/admin/settings`.
2. Hacé clic en **➕ Agregar LLM**.
3. Completá:
   - **Proveedor:** `ollama`
   - **Nombre:** `Ollama Local`
   - **Endpoint:** `http://192.168.1.45:11434` (cambiá la IP)
   - **API Key:** dejar vacío
   - **Modelo:** `llama3`
4. Hacé clic en **📋 Listar modelos** para ver disponibles.
5. Hacé clic en **💾 Guardar** y **🧪 Probar conexión**.

---

## 🔷 Opción C — OpenAI

1. Andá a 👉 [platform.openai.com/api-keys](https://platform.openai.com/api-keys)
2. Creá una key.
3. En el panel:
   - **Proveedor:** `openai`
   - **Endpoint:** `https://api.openai.com/v1`
   - **API Key:** tu key
   - **Modelo:** `gpt-4o` o `gpt-3.5-turbo`

---

## ⚡ Opción D — Groq (muy rápido)

1. Andá a 👉 [console.groq.com/keys](https://console.groq.com/keys)
2. Creá una key.
3. En el panel:
   - **Proveedor:** `groq`
   - **Endpoint:** `https://api.groq.com/openai/v1`
   - **Modelo:** `llama3-70b-8192` o similar

---

## ⭐ Establecer default

Para que un LLM se use por defecto:
1. Andá a `/admin/settings`.
2. Hacé clic en **⭐ Establecer como default** en la config que prefieras.

## 🔄 Fallback automático

Usá las flechas **↑ ↓** para ordenar los LLMs. Si el primero falla, el panel prueba el segundo, y así sucesivamente.

> [!TIP]
> Recomendamos tener al menos 2 configuraciones: una principal y una de respaldo.

## 🔑 BYOK — cada empresa con su propia key (CW-84)

Si tu panel atiende a varias empresas (multi-tenant), cada una puede usar **su propio proveedor LLM**: su API key, su modelo y su facturación, en lugar del proveedor del sistema. El asistente en `/admin/byok` guía el alta en 3 pasos (proveedor → credenciales → activar con prueba real de conexión). La key se guarda encriptada y nunca se muestra completa. Si el proveedor propio falla, el panel vuelve solo al del sistema; si la key es rechazada (401/403), el override se desactiva automáticamente con el motivo visible. Detalle completo en la guía [`byok.md`](./byok.md).
