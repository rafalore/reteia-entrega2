---
title: Alta de publicidad (onboarding de Ads)
description: Conectá tus cuentas publicitarias con el asistente de 6 pasos de /admin/onboarding/ads: objetivo, plataformas, prueba de conexión, cuentas, presupuesto diario y revisión final.
audience: user
tags: [guides, ads, onboarding, publicidad, wizard]
last_verified: 2026-11-12
status: draft
---
# 🚀 Alta de publicidad (onboarding de Ads)

El **onboarding de Ads** es un asistente de 6 pasos que te deja listo para anunciar: conecta tus cuentas publicitarias, elige plataformas y deja configurados tus valores por defecto (moneda, zona horaria, presupuesto diario y audiencia).

> [!TIP]
> El asistente **guarda tu progreso solo**: si lo cerrás a la mitad, al volver a **Redes sociales → Publicidad → Alta de publicidad** (`/admin/onboarding/ads`) retomás en el paso donde estabas.

## Qué hace

- Te hace elegir el **objetivo** de tus campañas pagas.
- Te muestra qué **plataformas** (Meta, LinkedIn, X, TikTok, Pinterest) tienen cuenta conectada.
- Te deja **probar la conexión** de cada plataforma antes de seguir.
- Guarda los **valores por defecto** que se van a usar cuando crees campañas.

## Requisitos previos

- Tener cuenta de negocio en la plataforma publicitaria que quieras usar.
- Tu usuario necesita permiso de ver publicidad pagada (lo tienen los roles con acceso a Ads).
- Si todavía no cargaste ninguna cuenta publicitaria, hacelo antes en **Redes sociales → Cuentas de publicidad** (`/admin/ad-accounts`): sin cuentas cargadas, las plataformas aparecen deshabilitadas en el paso 2.

## Los 6 pasos

### Paso 1: Objetivo principal

Elegí en el desplegable **Objetivo** lo que querés lograr: **Awareness** (reconocimiento de marca), **Tráfico al sitio**, **Engagement** (interacción), **Leads** o **Ventas**. Presioná **Siguiente →**.

### Paso 2: Plataformas publicitarias

- Marcá las redes donde querés publicar anuncios: **Meta Ads (Facebook / Instagram)**, **LinkedIn Ads**, **X Ads**, **TikTok Ads** y **Pinterest Ads**.
- Las plataformas **sin una cuenta conectada aparecen deshabilitadas** con el aviso "(sin cuenta conectada)". Conectá la cuenta desde **Cuentas de publicidad** y volvé a este paso.

### Paso 3: OAuth y prueba de conexión

- Para cada plataforma que marcaste vas a ver su **Redirect URI** (copiala exacta en la app de la plataforma) y un link **Ir a [plataforma]** que abre su consola.
- Presioná **Probar conexión** en cada tarjeta: el panel verifica que la cuenta esté configurada y te muestra el resultado (✅ o ❌ con el motivo).

> [!NOTE]
> El OAuth real requiere apps aprobadas por cada plataforma. Por eso el botón **Probar conexión** usa el conector local para verificar que la cuenta esté bien cargada.

### Paso 4: Selección de cuentas publicitarias

- Por cada plataforma, elegí en el desplegable la **cuenta de Ads** que se va a usar.
- Si falta alguna, agregala desde **Cuentas de publicidad** antes de continuar.

### Paso 5: Moneda, zona horaria, presupuesto y audiencia

Configurá los valores por defecto de tus campañas:

- **Moneda**: USD, ARS o PYG.
- **Zona horaria**: la de tu cuenta publicitaria.
- **Presupuesto diario sugerido**: cuánto pensás gastar **por día** (el valor inicial sugerido es 20; podés cambiarlo después, campaña por campaña).
- **Audiencia sugerida**: una descripción corta de a quién le querés mostrar los anuncios.

### Paso 6: Revisar y finalizar

- Revisá el resumen (objetivo, plataformas, cuentas, moneda, zona horaria, presupuesto y audiencia).
- Si está todo bien, presioná **Guardar y finalizar**. El panel te lleva al **Panel de publicidad** (`/admin/ads`) con el alta completada.

## Errores comunes

| Síntoma | Causa probable | Solución |
|---|---|---|
| Una plataforma aparece deshabilitada | No hay cuenta activa para esa red | Cargala en **Cuentas de publicidad** (`/admin/ad-accounts`) |
| "Sin plataformas seleccionadas" | No marcaste ninguna red en el paso 2 | Volvé con **← Anterior** y marcá al menos una |
| "Sin cuentas conectadas" en el desplegable | La plataforma no tiene cuentas activas | Conectá la cuenta y repetí el paso 4 |
| La prueba de conexión da ❌ | Credenciales incompletas o vencidas | Revisá la cuenta en **Cuentas de publicidad** y probá de nuevo |

## Véase también

- [ADS_DASHBOARD](/admin/docs/guides/ADS_DASHBOARD.md) — el panel de publicidad, donde aterrizás al finalizar.
- [ADS_VIDEO](/admin/docs/guides/ADS_VIDEO.md) — creativos de video para Meta Ads.
- [CAMPAIGNS](/admin/docs/guides/CAMPAIGNS.md) — campañas editoriales (orgánicas).
