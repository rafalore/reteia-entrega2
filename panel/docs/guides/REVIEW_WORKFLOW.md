---
title: Flujo De Revisión Y Aprobación
description: La pantalla /admin/review lista todos los borradores generados por IA o creados manualmente. Desde /admin/review/:id podés editar, calificar, aprobar, rechazar o pedirle a un cliente que revise un borrador vía link firmado.
audience: user
tags: [guides, review, workflow, flujo, revision, aprobacion]
last_verified: 2026-11-12
status: verified
---
> [!TIP]
> Todo contenido generado pasa por revisión antes de publicarse. El flujo respeta roles: los editores pueden marcar como revisado; solo un administrador aprueba definitivamente.

# ✅ Flujo de Revisión y Aprobación

La pantalla `/admin/review` lista todos los borradores generados por IA o creados manualmente. Desde `/admin/review/:id` podés editar, calificar, aprobar, rechazar o pedirle a un cliente que revise un borrador vía link firmado.

![Lista de revisión](/admin/help-screenshots/review.png)

## ¿Qué hace esta pantalla?

- **Lista de borradores**: muestra todos los `drafts` ordenados por fecha, con indicadores de estado y bloqueos de edición.
- **Detalle de borrador**: editor WYSIWYG, metadatos, imagen hero, hashtags sugeridos, historial y feedback.
- **Aprobación multinivel**: editor revisa → administrador aprueba → el borrador queda listo para publicar.
- **Link de cliente**: genera una URL firmada (con expiración) para que un cliente apruebe o pida cambios sin iniciar sesión.

## ¿Por qué es útil?

Garantiza control editorial y trazabilidad: cada aprobación queda registrada en auditoría y se evita que dos usuarios editen el mismo borrador al mismo tiempo.

## Requisitos previos

- Tener permisos `posts.view` y `posts.edit` (editor) o `posts.publish` (admin).
- Para generar links de cliente: usuario autenticado con acceso al detalle del borrador.

## Estados de un borrador

| Estado | Significado |
|---|---|
| `pending` | Pendiente de revisión. |
| `approved` | Aprobado por un administrador; listo para publicar. |
| `rejected` | Rechazado; no se publica. |
| `published` | Ya fue publicado; desde el detalle podés republicarlo. |

> Nota: cuando un editor marca como revisado un borrador `pending`, el sistema guarda quién lo revisó en `approved_by`, pero el estado sigue siendo `pending` hasta que un admin lo apruebe.

## Paso a paso

### Revisar un borrador

1. Andá a **Revisar y publicar → Revisar** (`/admin/review`).
2. Hacé clic en el borrador que querés revisar.
3. Editá el título, el contenido, la imagen hero, la categoría o el país si es necesario.
4. (Opcional) Usá **Regenerar imagen** (o **Generar imagen hero** si todavía no tiene) para crear una nueva hero con IA.
5. Elegí una acción según tu rol:
   - **Marcar como revisado** (editor): guarda quién lo revisó y avisa que requiere aprobación de un administrador. El estado sigue en `pending`.
   - **Aprobar y habilitar publicación** (admin): pasa el borrador a `approved`.
   - **Rechazar**: pasa el borrador a `rejected`.

> [!IMPORTANT]
> Si dos personas abren el mismo borrador, el panel lo bloquea: el que llega segundo ve un aviso de que otro usuario lo está editando y un badge con el usuario. No podés editar hasta que lo libere. Ver [[COLLISION_LOCKS]].

### Dejar feedback o calificación

1. Dentro del detalle del borrador, completá la calificación de 1 a 5 estrellas.
2. Escribí un comentario con lo que hay que corregir.
3. Guardá. El feedback queda asociado al borrador.

### Enviar link de cliente

1. Abrí el borrador y hacé clic en **Generar link de cliente**.
2. Copiá la URL firmada y enviásela al cliente (el token expira, así que no la guardes para siempre).
3. El cliente puede aprobar o pedir cambios con un comentario. El equipo recibe un email (evento `client_approval`) y el feedback queda registrado en el borrador.

## Notificaciones

- Cuando un cliente aprueba o pide cambios, el panel notifica al equipo por email vía `client_approval` (suscriptible desde `/admin/email-configs`).
- Cuando un admin aprueba un borrador, el contenido se guarda en memoria (`approved_draft`) para que la IA lo use como referencia de estilo en futuras generaciones.

## Errores comunes

| Síntoma | Causa probable | Solución |
|---|---|---|
| "Solo un administrador puede aprobar y publicar." | Un editor intentó aprobar un borrador que ya estaba marcado como revisado. | Pedile la aprobación a un administrador. |
| "Solo un administrador puede aprobar definitivamente." | Un editor intentó usar la aprobación de admin. | Pedile la aprobación a un administrador. |
| "La calificación debe estar entre 1 y 5" | Se ingresó un número fuera de rango. | Usá una calificación válida. |
| "🔒 Este borrador lo está editando @usuario" | Otro usuario tiene el lock de colisión. | Esperá a que libere el borrador o pedile que cierre la pestaña. Ver [[COLLISION_LOCKS]]. |
| El link de cliente no funciona | El token expiró. | Regenerá el link desde `/admin/review/:id`. |

## Guías relacionadas

- [[COLLISION_LOCKS]] — Bloqueos de edición en equipo.
- [[PUBLISH_CONTENT]] — Cómo publicar borradores aprobados.
- [[REPURPOSING]] — Generar variantes de un borrador.
- [[EDITOR]] — Uso del editor WYSIWYG.

→ Volvé al [[INDEX|Índice de guías]].
