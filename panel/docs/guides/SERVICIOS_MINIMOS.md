---
title: Servicios mínimos y activación progresiva
description: Qué funciones de Reteia quedan siempre activas (el núcleo), cómo arrancar con lo mínimo y sumar funciones de a poco con presets o el wizard de módulos.
audience: user
tags: [guides, modules, presets, onboarding, configuracion]
last_verified: 2026-11-12
status: draft
---
# 🌱 Servicios mínimos y activación progresiva

Reteia arranca siempre usable: hay un **núcleo de funciones que no se pueden apagar** y un conjunto de funciones opcionales que vas prendiendo a medida que las necesitás. Esta guía explica qué queda siempre activo y cómo crecer de a poco sin saturar a tu equipo.

## El núcleo: siempre activo

Estas 8 funciones son el mínimo del sistema. No tienen toggle: ni vos ni un agente de IA pueden apagarlas, y ningún preset las toca.

| Función | Qué hace |
|---------|----------|
| Usuarios y accesos | Quién entra al panel y qué puede hacer cada uno. |
| Marca | Nombre, logo, colores y voz de tu empresa. |
| Base de conocimiento | La fuente de verdad de tu negocio: web, PDFs y preguntas frecuentes. |
| Creador de contenido con IA | Generá textos e imágenes con un asistente entrenado con tu información. |
| Calendario y publicación | Programá y publicá en tus redes desde un solo lugar. |
| Blog del sitio | Artículos que el sistema publica en tu página web. |
| Ayuda y documentación | Guías paso a paso y asistente de ayuda dentro del panel. |
| Licencia y estado | Estado de tu plan y datos de la instancia. |

Con solo el núcleo ya podés crear contenido con IA, programar publicaciones y mantener tu sitio: es el preset **Esencial** en la práctica.

## Cómo arrancar con lo mínimo

1. Entrá a **Configurar → Asistentes guiados** (`/admin/wizards`).
2. Abrí el [wizard de módulos](/admin/wizard/modules): te hace 2 preguntas (tamaño de empresa y objetivo) y te sugiere un preset.
3. Si querés lo mínimo posible, elegí **Esencial**: apaga todas las funciones opcionales y deja solo el núcleo.

Después, cuando una necesidad concreta aparezca (responder mensajes, medir resultados, automatizar), sumá funciones de una de estas dos formas:

- **De a una:** **Configurar → Módulos** (`/admin/modules`), tilde de la función que necesitás, guardar.
- **De a un paquete:** aplicá el preset **Estándar** (bandeja de mensajes, fuentes RSS, reportes, enlaces UTM y redes adicionales) y luego **Avanzado** (campañas, tests A/B, carga masiva, escucha social, agentes y flujos, webhooks). Los detalles de cada preset están en [Módulos y funciones on/off](/admin/docs/guides/MODULOS.md).

> [!TIP]
> Los que vienen apagados de fábrica —el modo agentes autónomos y sus disparadores— no los prende ningún preset, ni siquiera el Total. Se activan solo a mano, función por función. Ver [Modo agentes autónomos](/admin/docs/guides/AGENTIC_RUNTIME.md).

## Gestión por agentes de IA (modo agentes autónomos)

Si tenés activado el [modo agentes autónomos](/admin/docs/guides/AGENTIC_RUNTIME.md), los agentes pueden consultar y proponer cambios de funciones con 4 tools de gestión de servicios:

- **list_services**: ve el catálogo completo con estado actual.
- **service_status**: consulta el estado y el nivel de riesgo de una función.
- **enable_service / disable_service**: cambian el estado de una función.

Los guardrails son los mismos que para cualquier cambio sensible del panel:

- Las funciones del **núcleo** son intocables: el agente recibe un error claro y no pasa nada.
- Las funciones **protegidas** (premium o apagadas de fábrica, como el propio modo agentes): el agente solo puede **proponer** el cambio. La propuesta frena en la bandeja de aprobaciones (**Agentes → Aprobaciones**, `/admin/agentic/approvals`) y el efecto real se aplica recién cuando una persona aprueba. Todo queda registrado con quién aprobó.
- El resto de las funciones: el agente puede cambiarlas directamente, igual que vos desde Módulos.

## Preguntas frecuentes

**¿Cómo sé qué tengo activado ahora?**
En **Configurar → Módulos** (`/admin/modules`) ves cada función con su tilde actual, agrupada por categoría.

**¿Puedo volver atrás después de activar algo?**
Sí: la misma tilde la desactiva. Los datos de la función quedan intactos mientras está apagada.

**¿Un agente puede desactivarme funciones sin avisar?**
No: las funciones protegidas siempre frenan en tu aprobación, y las del núcleo no las puede tocar nadie.

## Soporte

¿Dudas sobre qué activar primero? Escribinos por el chat de ayuda del panel o consultá [Módulos y funciones on/off](/admin/docs/guides/MODULOS.md).
