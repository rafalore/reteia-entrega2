---
title: Pre-compresión con IA local (ahorro de tokens)
description: Antes de llamar a la IA de pago, un modelo chico de tu servidor local (Ollama) resume el contexto de tu sitio en pocas líneas. La IA principal recibe solo el resumen y gastás muchos menos tokens.
audience: user
tags: [guides, ai, ollama, tokens, ahorro, slm]
last_verified: 2026-11-12
status: draft
---
> [!NOTE]
> Módulo opt-in: viene apagado por defecto y ningún preset lo activa. Se prende desde **Configurar → Módulos** (`slm_precompress`), grupo **Inteligencia artificial**, o desde el wizard **Funciones avanzadas de IA** (`/admin/wizard/ia-sota`).

# 🗜️ Pre-compresión con IA local (ahorro de tokens)

Cuando generás contenido, el panel le manda a la IA principal un **contexto**: datos de tu sitio web, de tu marca y de campañas anteriores. Ese contexto puede ser largo (miles de tokens) y, si la IA principal es de pago, **cada token de contexto se paga**.

Este módulo hace una trampita elegante: antes de llamar a la IA de pago, le pide a un **modelo chico que corre en tu propio servidor** (Ollama, gratis) que **resuma ese contexto en pocas líneas**. La IA principal recibe solo el resumen, que es mucho más barato, y escribe el contenido con la misma información clave.

## ¿Qué hace, en criollo?

1. Leés o actualizás tu contexto como siempre (**Actualizar contexto RAG** en Proveedores de IA).
2. Generás contenido como siempre (Creador de contenido, campañas, etc.).
3. Con el módulo activo, el panel primero le pasa el contexto a tu Ollama local y le dice: *"resumime esto en 120 palabras, sin inventar nada"*.
4. La IA de pago recibe **solo el resumen** (y el pedido de siempre) → gastás muchos menos tokens.

## Cómo activarla (paso a paso)

1. Andá a **Configurar → Módulos** (`/admin/modules`).
2. En el grupo **Inteligencia artificial**, buscá **Pre-compresión con IA local (ahorro de tokens)**.
3. Marcá el interruptor para prenderla. Listo, no hay que configurar nada más.

También podés prenderla desde el wizard **Funciones avanzadas de IA**: es el último checkbox de la lista.

## Qué se ve cuando funciona

**Nada diferente en pantalla, a propósito.** La generación de contenido se ve exactamente igual: el ahorro pasa por dentro. Si querés comprobar que está funcionando:

- Activá el módulo **Observabilidad (trazas de IA)** y mirá los **tokens de entrada** de las llamadas al modelo principal: con la pre-compresión activa, deberían bajar respecto a antes.
- En los registros del servidor vas a ver que cada generación hace primero una llamada corta a Ollama (el resumen) y después la llamada normal a la IA principal.

## Qué pasa si Ollama está apagado

**Nada malo.** Si el servidor local no responde, está apagado o tarda demasiado, el panel usa el **contexto completo**, igual que antes de activar el módulo. No se rompe la generación, no ves errores, no se pierde contenido: la función simplemente no aplica ese día. Cuando Ollama vuelve, la pre-compresión vuelve sola.

## Requisitos

- Tener **Ollama configurado** como proveedor local (es el proveedor con el que el panel habla con tu servidor propio; si ya generás contenido con un modelo local, ya lo tenés).
- Una IA principal configurada (local o en la nube): la pre-compresión solo reduce lo que se le manda a esa IA.

> Sitio oficial de Ollama: [ollama.com](https://ollama.com)

## Preguntas frecuentes

**¿El resumen puede perder datos importantes de mi marca?**
El modelo local se instruye para conservar lo esencial (qué hacés, productos, cifras, diferenciadores) y para no inventar nada. Si notás que falta algo en los textos, desactivá el módulo y volvés al comportamiento anterior en el acto.

**¿Sirve si mi IA principal también es local (Ollama)?**
Sí, aunque el ahorro es de tiempo de cómputo, no de dinero. El módulo tiene más sentido cuando la IA principal es de pago (OpenRouter, OpenAI, Groq, etc.).

**¿Cada cuánto se resume el contexto?**
En cada generación de contenido, justo antes de llamar a la IA principal. No hay pasos extra para vos.

**¿Puedo apagarla cuando quiera?**
Sí: desde **Configurar → Módulos**, o volviendo al wizard **Funciones avanzadas de IA**. Al apagarla, el panel vuelve a mandar el contexto completo a la IA principal.
