---
title: Wizard de alta de cliente (First Run)
description: Dá de alta un cliente en todo el sistema con 4 datos básicos; redes, ads, email y CRM quedan apagados salvo que los actives.
audience: owner
tags: [guides, onboarding, first-run, wizard, altas]
last_verified: 2026-09-21
status: draft
---
# 🚀 Wizard de alta de cliente (First Run)

El asistente **Alta de cliente nuevo** (`/admin/onboarding`) da de alta un cliente en todo el sistema de una vez: tenant en Reteia, registro en Odoo y provisión en SgChat. Con los datos básicos ya queda funcionando; todo lo demás es opt-in.

## Qué hace

- **Paso 1 — Datos del cliente:** 4 campos (nombre, slug, plan, email del administrador). El plan por defecto es *Starter*, el mínimo viable; se puede cambiar después.
- **Pasos 2 a 4 — Provisionado automático:** al avanzar, el asistente crea el tenant en Reteia, registra al cliente en Odoo por MCP y provisiona SgChat. Cada paso muestra su estado real; si algo falla, no se aborta nada: queda pendiente y se reintenta sin duplicar registros.
- **Paso 5 — Extras (opcionales):** toggles para redes sociales, publicidad, email y CRM. **Todo queda apagado por defecto.** Marcar un extra solo lo anota; la conexión real ocurre en el asistente de cada extra (hay un enlace directo en cada ayuda).
- **Paso 6 — Resumen:** muestra el estado honesto de cada sistema, un aviso de «Tu sistema ya está funcionando» cuando el tenant de Reteia existe, y la lista exacta de extras activados (con botón a su asistente) y de los que quedan disponibles para después.

## Cuándo usarlo

- Alta de un cliente nuevo de punta a punta sin tocar sistemas a mano.
- Reanudar un alta que quedó a medias: el asistente continúa donde quedó (el slug es la clave).
- Reintentar un paso fallido sin duplicar nada (usa claves de idempotencia estables).

## Cómo abrirlo

Andá a **Configuración → Alta de cliente** (`/admin/onboarding`). Solo el rol owner puede ejecutarlo.

## Reglas importantes

- **Atrás nunca pierde datos:** podés volver a cualquier paso; lo cargado queda guardado.
- **Nada se finge:** un paso solo se marca listo cuando el sistema correspondiente lo confirmó (o un humano confirmó una carga manual auditada).
- **Extras opt-in:** si terminás sin activar extras, el sistema queda 100 % operativo y válido, sin claves externas ni estados inválidos.
- **Idempotente:** ejecutar el asistente dos veces con el mismo slug reanuda la misma corrida, no crea una duplicada.

## Guía relacionada

- [Módulos y funciones on/off](/admin/docs/guides/MODULOS.md) — para definir qué funciones ve el cliente después del alta.
