---
title: Configurar TikTok Shop
description: Partner API de TikTok Shop — productos, pedidos y fulfillment con aprobación humana
audience: user
tags: [guides, tiktok, tiktok-shop, partner]
last_verified: 2026-11-12
status: verified
---

# 🛍️ Configurar TikTok Shop

> [!WARNING]
> La Partner API de TikTok Shop **no es self-service**: requiere que TikTok apruebe tu tienda como seller/partner. Este módulo (CW-120) es un scaffold: las funciones de lectura y el flujo de aprobación humana están implementadas y testeadas con mocks, pero en producción solo funcionan con credenciales Partner reales y tienda aprobada.

## Lo que necesitás

- Una tienda de TikTok Shop aprobada (seller o partner).
- Una app registrada en el TikTok Shop Partner Center con **app_key** y **app_secret**.
- El módulo `tiktok_shop` activo en **Módulos → Redes** (viene apagado por defecto).

---

## Camino de aprobación Partner (paso a paso)

1. **Creá la tienda.** Afiliá una tienda en TikTok Shop y completá la verificación de seller (datos fiscales, método de cobro y logística del país donde vendés).
2. **Entrá al Partner Center.** Iniciá sesión en 👉 [partner.tiktokshop.com](https://partner.tiktokshop.com/) con la cuenta de la tienda y registrá tu app de integración.
3. **Completá el app review.** TikTok revisa la app y habilita los permisos de lectura de productos/pedidos y de escritura de fulfillment. Sin esta aprobación la API responde 401/403.
4. **Usá solo URLs HTTPS.** Desde junio de 2026 TikTok exige URLs HTTPS para cualquier callback o redirect registrado en la app; las URLs HTTP planas se rechazan en el registro.
5. **Obtené las credenciales.** Copiá el **app_key** y el **app_secret** de la app aprobada.
6. **Configurá el panel.** Definí las variables de entorno:

   ```bash
   TIKTOK_SHOP_APP_KEY=tu_app_key
   TIKTOK_SHOP_APP_SECRET=tu_app_secret
   ```

7. **Activá el módulo.** Andá a **Módulos → Redes** y activá "TikTok Shop (Partner API)".

---

## Qué soporta el panel

- **Lectura (directa):** listado de productos (`getTiktokShopProducts`), pedidos (`getTiktokShopOrders`) y detalle de fulfillment de un pedido (`getTiktokShopFulfillment`). Las requests se firman con sign V2 (HMAC-SHA256 del app_secret sobre `app_key|timestamp|body`) y viajan con los headers `x-tts-app-key`, `x-tts-timestamp` y `x-tts-signature`.
- **Escritura (con aprobación humana):** un cambio de estado de pedido **nunca** se ejecuta directo. `requestTiktokShopOrderStatusUpdate` encola un ítem de revisión `pending` en la bandeja de entrada; recién cuando una persona lo aprueba, el panel llama a la API de TikTok Shop y marca el ítem como procesado.

---

## Solución de problemas

| Síntoma | Causa probable | Qué hacer |
| --- | --- | --- |
| "Activalo desde Módulos → Redes" | El módulo `tiktok_shop` está apagado | Activarlo en Módulos → Redes |
| "Credenciales de TikTok Shop no configuradas" | Faltan las variables de entorno | Definir `TIKTOK_SHOP_APP_KEY` y `TIKTOK_SHOP_APP_SECRET` |
| HTTP 401/403 | App sin app review aprobado o permisos insuficientes | Completar la aprobación Partner y los permisos de la app |
| HTTP 429 | Rate limit de la Partner API | Reintentar más tarde; el panel reporta el límite explícito |
| HTTP 422 | Payload inválido (cursor, page size, estado) | Revisar parámetros; el mensaje de TikTok viene en el error |
| La URL de callback se rechaza al registrar la app | URL HTTP plana | Usar HTTPS (obligatorio desde junio de 2026) |
