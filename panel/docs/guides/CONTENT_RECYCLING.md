---
title: Guía: Content Recycling / Evergreen Queue
description: El módulo Recycling permite identificar publicaciones exitosas y reprogramarlas automáticamente con variaciones de texto generadas por IA. Cada item requiere…
audience: user
tags: [guides, content, recycling, guia, evergreen, queue]
last_verified: 2026-11-12
status: draft
---
# Guía: Content Recycling / Evergreen Queue

El módulo **Recycling** permite identificar publicaciones exitosas y reprogramarlas automáticamente con variaciones de texto generadas por IA. Cada item requiere aprobación humana antes de ejecutarse (HITL por defecto).

> [!TIP]
> Mantené la aprobación manual activa: revisá la variación que generó la IA antes de que se publique para conservar el control editorial sobre tus cuentas.

## Tabla de contenidos

1. [Conceptos](#conceptos)
2. [Requisitos](#requisitos)
3. [Ciclo de vida de un item](#ciclo-de-vida-de-un-item)
4. [Cómo usar la UI](#cómo-usar-la-ui)
5. [Sugerencias automáticas](#sugerencias-automáticas)
6. [Variaciones con IA](#variaciones-con-ia)
7. [Scheduler](#scheduler)
8. [Permisos y audit logs](#permisos-y-audit-logs)
9. [Troubleshooting](#troubleshooting)

---

## Conceptos

- **Evergreen content**: contenido que sigue siendo relevante con el tiempo y puede republicarse.
- **Recycling queue**: lista de items programados para republicación con reglas de intervalo, canal y cuenta.
- **Auto-variation**: el LLM genera una versión ligeramente diferente del post original en cada ejecución.
- **Engagement score**: métrica usada para sugerir candidatos. Se calcula como `likes + comments + shares`.

---

## Requisitos

- Al menos un borrador aprobado (`status = 'approved'`).
- Al menos una cuenta de red social configurada y activa.
- Configuración LLM activa para variaciones automáticas (opcional; si falla, se usa fallback).
- Permiso `posts.publish` para crear, aprobar, pausar o eliminar items.

---

## Ciclo de vida de un item

```
[pending] → aprobar → [scheduled] → vence next_run_at → [published] → [scheduled] (siguiente ciclo)
   ↑                         ↓
   └──────────── pausar ←────┘
```

| Estado | Descripción |
|--------|-------------|
| `pending` | Creado manualmente o desde sugerencias. Espera aprobación. |
| `approved` | Aprobado pero aún sin scheduler asignado (transitorio). |
| `scheduled` | Listo para ejecutarse cuando llegue `next_run_at`. |
| `published` | Ejecutado al menos una vez. Vuelve a `scheduled` si quedan repeticiones. |
| `paused` | Pausado manualmente o porque se alcanzó `max_repeats`. |

---

## Cómo usar la UI

1. Ir a **Revisar y publicar → Reciclaje** (`/admin/recycling`).
2. En el panel derecho, seleccionar:
   - Borrador aprobado.
   - Canal y cuenta destino.
   - Intervalo en días (por defecto 30).
   - Máximo de repeticiones (por defecto 5).
   - Prompt de variación opcional.
3. Hacer clic en **Crear item**.
4. El item aparece en la tabla con estado `pending`.
5. Cuando esté listo, hacer clic en **Aprobar**.

### Desde sugerencias

1. En la tabla inferior se muestran publicaciones exitosas.
2. Hacer clic en **Añadir a recycling** para crear un item pre-completado.
3. Aprobar el item para que entre en la cola.

---

## Sugerencias automáticas

El sistema analiza publicaciones exitosas de los últimos 180 días y propone candidatos con engagement mayor a un umbral (por defecto 10 interacciones).

Endpoint: `GET /admin/recycling/suggest?min_engagement=10`

Pueden ajustarse los parámetros desde la función `suggestEvergreenPosts(minEngagement, days, limit)` en `src/recycling.ts`.

---

## Variaciones con IA

Cada vez que un item se ejecuta:

1. Se lee el borrador original.
2. Se genera una variación con el LLM configurado.
3. Si el LLM falla, se aplica un fallback manual.
4. Se crea un nuevo borrador `approved` con el contenido variado.
5. Se inserta una publicación programada para el momento actual.
6. Se invoca el scheduler existente para publicar inmediatamente.

El prompt por defecto pide una variación fresca que mantenga la idea central, cambie el gancho inicial y evite metatexto. Se puede personalizar por item desde el formulario.

---

## Scheduler

El scheduler revisa la cola cada 60 segundos junto con las publicaciones agendadas. El proceso:

1. Busca items con estado `scheduled` o `approved` cuyo `next_run_at` sea menor o igual a `now`.
2. Para cada item vencido, llama a `publishRecyclingItem`.
3. Incrementa `repeat_count`, calcula el próximo `next_run_at` y actualiza el estado.
4. Si `repeat_count >= max_repeats`, el item pasa a `paused`.

---

## Permisos y audit logs

- Listar y ver sugerencias: cualquier usuario autenticado.
- Crear, aprobar, pausar y eliminar: requiere permiso `posts.publish`.
- Cada acción se registra en `audit_logs` con el usuario, IP y detalles del item.

---

## Troubleshooting

| Síntoma | Causa probable | Solución |
|---------|----------------|----------|
| No aparecen sugerencias | No hay publicaciones con engagement suficiente | Publicar más contenido o bajar `minEngagement`. |
| La variación es igual al original | LLM no configurado o devolvió error | Revisar configuración LLM; el fallback añade un emoji de reciclado. |
| El item no se publica | Estado no es `scheduled` o `next_run_at` es futuro | Aprobar el item y esperar el próximo ciclo del scheduler. |
| Se alcanzó el máximo de repeticiones | `repeat_count >= max_repeats` | Editar el item (próximamente) o crear uno nuevo. |

---

## Archivos relacionados

- `src/recycling.ts`: lógica de negocio.
- `src/db.ts`: tabla `recycling_queue` y helpers CRUD.
- `src/index.ts`: rutas admin y scheduler.
- `src/views.ts`: página `/admin/recycling`.
- `src/recycling.test.ts`: tests unitarios.
