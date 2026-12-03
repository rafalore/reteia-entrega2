---
title: Manual White-Label / Reventa
description: Índice del manual para revendedores de Reteia — configuración de marca, clientes, precios, plantillas legales y soporte.
audience: reseller
tags: [reseller, white-label, indice]
last_verified: 2026-09-04
status: verified
---

> [!TIP]
> ¡Bienvenido al manual de reventa! Este manual te muestra, paso a paso y sin tecnicismos, cómo vender Reteia con la marca de tus clientes: qué se puede personalizar hoy, cómo gestionar clientes y licencias, y con qué herramientas de soporte contás.

# 🏷️ Manual White-Label / Reventa

## ¿Qué es este manual?

Es la guía para quien **revende Reteia a clientes finales**. Cada cliente recibe su propia instalación del panel (su propio servidor y dominio) con la marca de su empresa. Todo lo que se describe acá existe y funciona en el sistema: nada de esto es promesa futura.

> [!IMPORTANT]
> Este manual es **privado**: solo se ve dentro del panel, con usuario y contraseña, en `/admin/docs/reseller/`. No lo compartas con clientes finales.

---

## 📖 Capítulos

1. [🚀 Configurar una instancia re-vendida](/admin/docs/reseller/SETUP.md) — provisión, marca, white-label, dominio y SSL.
2. [👥 Gestión de clientes](/admin/docs/reseller/CLIENTES.md) — alta de clientes, instancias, licencias, usuarios y facturación.
3. [💰 Modelo de precios](/admin/docs/reseller/PRICING.md) — herramientas de precios que existen y un modelo comercial sugerido.
4. [⚖️ Plantillas legales](/admin/docs/reseller/PLANTILLAS_LEGALES.md) — puntos de partida de TOS y privacidad para tu cliente final.
5. [🛟 Soporte](/admin/docs/reseller/SOPORTE.md) — qué podés resolver vos y cuándo escalar.

---

## ✅ Qué incluye el white-label hoy

Verificado contra el código del panel (2026-09-04):

- **Marca completa** configurable desde `/admin/brand`: nombre, logo claro/oscuro, favicon, colores, título del panel y colores de la app (PWA).
- **Login y panel sin marca Reteia**: con el entitlement `white_label` activo se oculta *Powered by Reteia* y se muestra la marca del cliente.
- **App instalable (PWA)** con el nombre, iconos y colores del cliente; el botón de instalación dice *Instalar \<Nombre de la empresa\>*.
- **Dominio propio por cliente** con HTTPS gratuito (Let's Encrypt).
- **Facturación manual** por cantidad de cuentas sociales (`/admin/billing`) y registro de pagos.

> [!WARNING]
> El sistema **no cobra automáticamente** a los clientes finales. Los pagos se registran a mano. El capítulo de precios lo explica en detalle.

---

## 📚 Guías de referencia

- [🎨 Configuración de Marca](/admin/docs/guides/BRAND_SETUP.md)
- [🔒 HTTPS con Let's Encrypt](/admin/docs/guides/SSL_SETUP.md)
- [📄 Gestión de licencias](/admin/docs/guides/LICENSE_MANAGEMENT.md)
- [👥 Usuarios y Roles](/admin/docs/guides/USERS_AND_ROLES.md)
- [🛠️ Solución de Problemas](/admin/docs/guides/TROUBLESHOOTING.md)
- [💾 Backups](/admin/docs/guides/BACKUP.md)
