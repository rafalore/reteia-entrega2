---
title: Reportes narrativos
description: Informes semanales redactados por IA sobre el rendimiento de tus redes: qué funcionó, qué no, comparativa entre canales y recomendaciones, enviables por email.
audience: user
tags: [reportes, analytics, email, automatización]
last_verified: 2026-11-12
status: verified
---

# 📖 Reportes narrativos

Los **Reportes narrativos** (`/admin/reports/narrative`) son informes redactados por la IA sobre cómo le fue a tu contenido en redes durante la última semana. En vez de solo números, te entregan un texto que explica qué funcionó y por qué, qué no, una comparación entre canales y recomendaciones concretas para la semana que viene.

## Para qué sirve

- **Generar el informe semanal** con un clic, basado en tus publicaciones exitosas y el rendimiento de cada red de los últimos 7 días.
- **Leerlo en el panel**: cada informe tiene un resumen corto y el contenido completo.
- **Enviarlo por email** a las personas suscriptas al reporte semanal, con la identidad de tu marca.
- **Programarlo**: el panel puede generarlo y enviarlo solo cada semana (se configura en los reportes programados).
- El historial guarda los últimos 50 informes, con su estado: **Pendiente** (todavía no enviado) o **Enviado** (con fecha de envío).

## Cómo usarlo

1. Andá a **Administrar → Reportes** (`/admin/reports/narrative`).
2. Tocá **Generar reporte semanal**. La IA analiza las métricas de la semana y crea el informe; puede tardar unos segundos.
3. En la tabla vas a ver el nuevo informe con su título (por ejemplo, "Informe narrativo - weekly - 2026-09-04"), el período, la fecha de creación y el estado **Pendiente**.
4. Tocá **Ver** para leerlo. La pantalla de detalle muestra:
   - Encabezado con título, período, fecha de creación y si ya fue enviado.
   - **Resumen**: las primeras líneas del informe.
   - **Contenido**: el informe completo (resumen ejecutivo, qué funcionó, qué no, comparativa entre canales y recomendaciones).
5. Para mandarlo por correo, tocá **Enviar** en la tabla o **Enviar por email** en el detalle. El informe llega a todos los suscriptos al reporte semanal y su estado pasa a **Enviado**.

## Consejos

> [!TIP] 💡
> **El estilo del informe es configurable.** El texto se genera con el prompt `narrative_reporter`; si querés otra estructura o tono, ajustalo desde [[MASTER_PROMPT]] antes de generar.

> [!TIP] 💡
> **A quién llega depende de las suscripciones de email.** El envío va a las personas suscritas al evento "reporte semanal" en las notificaciones por email. Nadie suscrito = nadie recibe, aunque el informe se genere bien.

> [!TIP] 💡
> **Generalo siempre después de cerrar la semana de publicaciones.** El informe mira los últimos 7 días corridos; si generás un lunes a la mañana, la semana que evalúa termina ese mismo día.

## Problemas comunes

> [!WARNING] ⚠️
> **El informe dice "Error generando informe: …"** — La IA no pudo escribir el informe (por ejemplo, el proveedor de lenguaje no está configurado o no respondió). Revisá la configuración en [[LLM_SETUP]] y generá el informe de nuevo.

> [!WARNING] ⚠️
> **Toco Enviar y nadie recibe el correo** — No hay suscriptos al reporte semanal, o el envío de email no está configurado. Verificá las suscripciones en la configuración de notificaciones por email ([[NOTIFIER]]) y el proveedor de correo en [[EMAIL_CHANNEL]].

> [!WARNING] ⚠️
> **"Enviar" devuelve una lista de errores con direcciones de email** — Algunos correos fallaron. El error indica la dirección y la causa (casilla llena, servidor rechazado, etc.). Corregí el dato del suscriptor o reintentá más tarde; los que sí salieron ya llegaron.

> [!WARNING] ⚠️
> **El informe está marcado Enviado pero el texto parece vacío o corto** — La IA respondió con muy poco contenido. Borrá ese informe (no aporta) y generá otro; si se repite, revisá el prompt `narrative_reporter` y el estado del proveedor de lenguaje.

> [!WARNING] ⚠️
> **No veo el botón de generar o enviar** — Generar y enviar requieren permiso de gestión de reportes (`reports.manage`); ver los informes alcanza con `reports.view`. Pedile a un administrador el permiso que te falta en Usuarios y roles.

## Guías relacionadas

- [[ANALYTICS]] — Las métricas en crudo que alimentan el informe.
- [[NOTIFIER]] — Suscripciones y envío de reportes por email.
- [[EMAIL_CHANNEL]] — Configurar el proveedor de correo.
- [[LLM_SETUP]] — Proveedor de lenguaje que redacta el informe.

→ Volvé al [[INDEX|Índice de guías]].
