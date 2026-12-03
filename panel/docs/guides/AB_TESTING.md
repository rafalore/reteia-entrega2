---
title: A/B Testing
description: 1. Abrí el test recién creado. 2. Revisá las variantes y la métrica elegida. 3. Hacé clic en Iniciar. 4. El test pasa a estado Activo.
audience: user
tags: [guides, ab, testing]
last_verified: 2026-11-12
status: draft
---
> [!TIP]
> Compará versiones de contenido y dejá que el panel elija la mejor según métricas reales.

# 🧪 A/B Testing

## 📝 Crear un test

1. Andá a **Administrar → Tests A/B** (`/admin/ab-tests`).
2. Hacé clic en **Nuevo test**.
3. Completá:
   - **Nombre**: identificá la campaña.
   - **Hipótesis**: qué querés validar.
   - **Métrica principal**: engagement, clicks, reach o conversions.
4. Seleccioná al menos **2 borradores** como variantes.
5. Guardá el test.

> [!INFO]
> Solo aparecen borradores que aún no estén asignados a otro test.

---

## ▶️ Iniciar el test

1. Abrí el test recién creado.
2. Revisá las variantes y la métrica elegida.
3. Hacé clic en **Iniciar**.
4. El test pasa a estado **Activo**.

---

## 📊 Publicar y medir

1. Publicá cada variante a través de `/admin/deploy` o de **Revisar → Revisar** (`/admin/review`).
2. El panel recolecta métricas automáticamente cada 6 horas (LinkedIn personal y blog).
3. Para otras redes, asegurate de tener las credenciales OAuth configuradas.
4. Volvé a **Administrar → Tests A/B** (`/admin/ab-tests/:id`) para ver el reporte en tiempo real.

---

## 🏆 Completar y elegir ganador

1. Cuando tengas suficientes datos, hacé clic en **Completar**.
2. El panel calcula el ganador según la métrica principal.
3. Se guarda `winner_draft_id` en el test.
4. Podés republicar la variante ganadora o usarla como base para futuros borradores.

> [!INFO]
> Si no hay datos suficientes, el test se completa sin ganador y te avisa.

---

## ⏸️ Pausar o eliminar

- **Pausar**: detiene la recolección temporalmente.
- **Eliminar**: libera los borradores para otros tests.
- Cada acción queda registrada en `audit_logs`.

---

## 📈 Métricas soportadas

| Métrica | Cuándo usarla |
|---|---|
| **Engagement** | General, combinación de reacciones, comentarios y shares. |
| **Clicks** | CTAs, enlaces, "ver más". |
| **Reach** | Alcance y visibilidad. |
| **Conversions** | Cuando tenés tracking de conversiones configurado. |

> [!TIP]
> Dejá correr el test al menos 48-72 horas para obtener una muestra representativa.
