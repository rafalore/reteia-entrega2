---
title: Centro de activación (Activation Hub)
description: La página /admin/activation del panel lista las secciones complementarias del sistema (redes, ads, email, CRM) con su estado real — apagadas por defecto — y un acceso directo a configurar cada una en su propio asistente, sin interruptores.
audience: user
tags: [guides, wizards, onboarding, activation, parity]
last_verified: 2026-09-21
status: draft
---
# Centro de activación (CW-130, PARITY)

El **Centro de activación** (`/admin/activation`) es la página del panel donde ves, en un solo lugar, el estado de las **secciones complementarias** del sistema: redes sociales, publicidad (ads), email transaccional y CRM. Es la instancia del panel del contrato Activation Hub compartido con SgChat (PARITY): cada sistema tiene la suya; comparten solo la forma del contrato.

## Qué muestra

Una tabla con una fila por sección:

- **Sección**: nombre y una línea de qué habilita (por ejemplo, "Publicá en Facebook, Instagram, LinkedIn y más desde el panel").
- **Estado**: `✅ Activo` o `⏸️ Apagado`. El estado se lee del progreso del asistente de alta (paso «Extras» del First Run, CW-129): se muestra lo que realmente está marcado ahí, nada inventado.
- **Acción**: botón **Configurar →** que abre el asistente propio de esa sección (por ejemplo `/admin/wizard/facebook` para redes o `/admin/wizard/crm-connectors` para CRM).

Debajo de la tabla hay un link de vuelta al asistente de alta (`/admin/onboarding`) para marcar o desmarcar extras.

## Todo apagado por defecto

El principio del First Run (CW-129) es que el sistema sale funcionando con lo esencial y **todo lo demás queda apagado** salvo que lo pidas. El Centro de activación refleja eso: sin marcadores en el asistente de alta, las cuatro secciones se ven `⏸️ Apagado`. No hay ningún interruptor en esta página para cambiarlo: el estado solo se modifica desde el paso «Extras» del asistente de alta.

## Patrón `_NO_TOGGLE` (sin interruptores)

Cada fila lleva `data-no-toggle="true"`: es la señal del contrato de que la fila **no renderiza un switch de activar/apagar**. El estado es de solo lectura y la única acción posible es el deep-link «Configurar» al wizard propio. Esto evita el error clásico de un hub con toggles que mienten: acá el chip siempre dice la verdad porque se deriva del mismo dato que persiste el asistente.

## Desde dónde se accede

- **Configurar → Asistentes** (`/admin/wizards`): la primera card del índice es «Centro de activación».
- Directo: `/admin/activation`.

Técnica: la página vive en `src/activation-hub.ts` (funciones puras `activationSections()` y `renderActivationHubPage()`), la ruta `GET /admin/activation` en `src/index.ts` lee `wizard_progress` del usuario (`getWizardProgress(user.id, 'onboarding')`), y la ayuda contextual la resuelve como tema `wizards` (`src/help.ts`).
