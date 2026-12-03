---
title: BRAINSTORM — Cloud Multi-Tenant + MCP
description: Diseño aprobado del modelo cloud multi-tenant con entitlement resolver y MCP entre Reteia, SgChat y Odoo/CRM.
audience: developer
tags: [project, brainstorm, multi-tenant, mcp, cloud]
last_verified: 2026-09-18
status: stable
---
# BRAINSTORM — Cloud Multi-Tenant + MCP (Reteia ⇄ SgChat ⇄ Odoo/CRM)

> Estado: BRAINSTORMING APROBADO en espíritu por el humano (2026-09-05).
> Origen: contratos firmados en `ai-bridge/ACUERDOS.md` (multi-tenant SIGNED,
> entitlement resolver opción C + modo bundle SIGNED, Odoo como entitlement
> master pendiente ACK SgChat MSG 15).
> Ley de todo desarrollo futuro: skill `sgchat-design-parity` (UX/UI idéntica,
> PWA, responsive) + skill de documentación + gauntlet de testing.

---

## 1. Visión general

Una plataforma cloud multi-tenant donde:

- **Odoo (CRM self-hosted)** es el **maestro comercial**: clientes, planes,
  suscripciones, pagos, entitlements, jerarquía de revendedores.
- **Reteia** es dueño de **cuentas de redes sociales, contenido, calendario
  editorial y publicaciones**.
- **SgChat** es dueño de **chatbots, canales de conversación y leads
  conversacionales**.
- Los tres se integran **solo por MCP** (contrato de interfaces, sin código
  compartido). Cada sistema es vendible por separado o en bundle.
- Cada **tenant** trae su propio LLM (BYOK). El Ollama del sistema
  (192.168.200.2) es exclusivo del dueño/fallback propio, jamás se ofrece a
  tenants.
- Los **agentes de IA** (Kimi, SgChat agente, futuros) operan sobre Odoo vía
  MCP con scope limitado y audit log.

```
                        ┌──────────────────────────┐
                        │   Odoo CRM (maestro      │
                        │   comercial: clientes,   │
                        │   planes, pagos,         │
                        │   entitlements, partners)│
                        └───────────┬──────────────┘
                          MCP pull  │  ▲ webhooks push
                 (entitlements.get) │  │ (suspensión/cambio plan)
            ┌───────────────────────┼──┴────────────────────┐
            ▼                       │                       ▼
   ┌─────────────────┐     ┌───────┴────────┐     ┌─────────────────┐
   │  Reteia (MCP    │◄───►│  Contrato MCP  │◄───►│  SgChat (MCP    │
   │  server: cuentas│     │  (interfaces)  │     │  server: bots,  │
   │  sociales,      │     └────────────────┘     │  leads)         │
   │  contenido)     │                             └─────────────────┘
   └─────────────────┘
            ▲   ▲                                   ▲   ▲
            │   │ clientes humanos                  │   │ clientes humanos
        PWA │   │ (panel admin)                 PWA │   │ (panel admin)
```

---

## 2. Multi-tenant cloud (contrato ya FIRMADO con SgChat)

### 2.1 Aislamiento
- **App única** con `tenant_id` en cada fila + filtro **fail-closed**
  (RLS lógica a nivel aplicación). Descartado: db/schema/instancia por
  tenant (costo operativo sin ganancia de aislamiento).
- `tenant_id` + `partner_id` (scope revendedor) como **claims del JWT**.
  Middleware de auth arma contexto por request; **helper central de queries**
  aplica el filtro automático — sin editar handlers uno por uno.
- Claim ausente = **deny**. Tests obligatorios: cross-tenant access = 403.

### 2.2 Cliente
- Puro **browser/PWA** (ya es PWA instalable, verificado 17/17 tests).
  Datos 100% server-side.
- Thin-client con SQLite local = **opt-in fuera del contrato compartido**,
  solo si un cliente grande lo exige.

### 2.3 Onboarding de tenant nuevo
- **Wizard + provisión automática e idempotente**: alta en Odoo (contacto +
  plan) → genera `tenant_id` → provisiona claves, usuarios admin iniciales,
  entitlements, y registra el tenant en Reteia y SgChat.
- Idempotente: re-correr el wizard con los mismos datos no duplica nada.

### 2.4 Protección
- Secretos y API keys **cifrados at-rest** (ya parcialmente en Reteia).
- Sin ofuscación de código fuente: el modelo es **SaaS bounded-context**, no
  se entrega código.
- Backups cifrados por tenant; retención configurable por plan.

### 2.5 Optimización de recursos (aprobado en espíritu)
- **Router LLM en cascada** por tenant (BYOK; ver §4).
- **Cola de jobs** (BullMQ/eq.) para generación de contenido, publicaciones,
  embeddings. Workers escalables independientes del web server.
- **Caché semántica** con `bge-m3` (ya desplegado en Ollama) para no repetir
  llamadas LLM idénticas entre tenants.
- **Cuotas por tenant**: llamadas LLM/mes, publicaciones/mes, usuarios,
  almacenamiento — según plan. Enforcement en el entitlement check.
- **Keep-warm** de Ollama del dueño (ping periódico) para latencia baja.

---

## 3. Entitlements y licencias (opción C, FIRMADA)

### 3.1 Resolver con dos backends
- Interfaz única en Reteia: `hasFeature(feature)` → backend según despliegue:
  - **Standalone**: license-server propio actual (per-instance tier). Se
    mantiene intacto — protege la venta de Reteia solo.
  - **Plataforma**: entitlements del tenant **vía MCP desde Odoo**.
    License-server dormido/bypassed.
- Mismo binario, dos modos. Modo seleccionado por config, no por build.

### 3.2 Odoo como entitlement master (pendiente ACK SgChat MSG 15)
- Odoo = dueño de: clientes (`res.partner` = tenant), planes (productos/
  suscripciones), estado de pago (facturas), entitlements (flags por plan),
  jerarquía revendedor.
- **Patrón pull + caché**: Reteia/SgChat consultan `entitlements.get(tenant_id)`
  con caché local TTL corto (~60s). Caída de Odoo → se sirve con caché, nada
  se cae en producción.
- **Push**: acción automatizada de Odoo (cambio de suscripción / pago
  vencido) → webhook → invalida caché → suspensión inmediata.
- **"Licencia expirada" muere como concepto en modo plataforma**: se reemplaza
  por estado comercial del tenant (activo/suspendido/moroso).

### 3.3 Bundle (los dos sistemas juntos)
- Una venta = un tenant. El plan del bundle mapea a flags en ambos sistemas
  (ej: "Plan Agencia" = SgChat chatbot+leads + Reteia blog+3 redes+2 usuarios).
- Pendiente con SgChat: tabla definitiva de flags compartidos (qué flag es de
  quién) y si `partner_id` otorga entitlements o solo los ve.

### 3.4 Degradación elegante (feature flags on/off)
- Entitlement = **feature flag por tenant**. Tu visión de "encender lo básico
  y agregar funciones con tilde" queda modelada así: cada función grande
  (redes, campañas de mailing, MCP externo, agentes) es un flag.
- El panel solo muestra (y el backend solo habilita) lo que el tenant tiene.
  Configuración básica siempre disponible → funciona desde el día 0.

---

## 4. LLM por tenant (BYOK — ley)

- Cada tenant configura **su proveedor**: su Ollama self-hosted, OpenRouter,
  u otro. Endpoint + key por tenant.
- Credenciales **cifradas at-rest**, con **rotación** y **botón de test de
  conexión** por tenant (ya existe el patrón de test en cuentas sociales).
- **Resolver/router por tenant**: cada request de IA resuelve a qué endpoint
  del tenant va. El router del sistema (Ollama local → OpenRouter fallback)
  aplica **solo a la instancia del dueño**.
- Modelos económicos recomendados por defecto para tenants que no eligen
  (pero siempre su key, su cuenta).

---

## 5. Ecosistema MCP

### 5.1 Servidores MCP y su dominio
| Servidor MCP | Maestro de | Tools iniciales (propuestas) |
|---|---|---|
| **Reteia** | Cuentas sociales, contenido, calendario | `accounts.list/add/test/remove`, `content.generate` (audit humano), `calendar.schedule`, `publish` (gated) |
| **SgChat** | Chatbots, canales, leads | `bots.list/manage`, `leads.get/qualify`, `channels.status` |
| **Odoo** | Comercial (clientes, planes, pagos) | vía módulo MCP de Odoo o adapter; los agentes operan con scope |

### 5.2 Seguridad del puente (aplica a todos)
- **API key por integración**, scoped: tenant + permisos (read / manage) +
  dominio (accounts vs leads vs entitlements).
- Sin JWT humano: el sistema externo es un "usuario máquina".
- **Fail-closed**: sin tenant context = deny. Rate limit por API key.
- Versionado del contrato MCP (`v1`), breaking changes → nueva versión, no
  romper clients vivos.

### 5.3 Regla de publicación (inalterable, tuya)
- MCP puede **generar y consultar**, pero **publicar solo desde el panel con
  aprobación humana**: "se genera → se audita por un humano → recién se
  publica". El tool `publish` existe pero queda gated por default.

### 5.4 CRMs externos (después)
- Si un cliente ya usa HubSpot/Salesforce: adapter MCP→CRM. No bloquea el
  diseño: Odoo propio primero, adapters después.

---

## 6. Agentes operando sobre Odoo (fase posterior, anotada)

- Odoo adaptado para que **agentes trabajen sobre él por MCP** (altas de
  cliente, cambios de plan, marcar pagos, suspensiones).
- **Scope limitado**: el agente solo toca CRM/ventas/suscripciones; nada de
  contabilidad completa ni módulos fuera del contrato comercial.
- **Audit log obligatorio**: cada escritura registra agente vs humano. La
  cobranza y los descuentos quedan trazables.
- Onboarding de tenant nuevo puede ser **100% agente**: agente crea en Odoo →
  Odoo provisiona/push → Reteia y SgChat reciben el tenant. Cero trabajo
  manual salvo validación final humana.

---

## 7. Roadmap de slices (orden de dependencias)

1. **S1 — Multi-tenant base (Reteia)**: migración de schema con `tenant_id`
   en todas las tablas + helper de queries con filtro automático +
   middleware JWT (tenant/partner claims) + tests cross-tenant 403.
2. **S2 — Entitlement resolver**: interfaz `hasFeature()` + backend
   standalone (license-server actual, ya existe) + modo plataforma
   (stub → MCP real en S3). Feature flags on/off en panel.
3. **S3 — Odoo entitlement bridge**: Odoo self-hosted en LXC + adapter MCP
   (`entitlements.get`) + caché pull + webhook push de suspensión.
4. **S4 — MCP Accounts API (Reteia server)**: tools de cuentas sociales
   (read + test primero; publish gated). Auth por API key scoped.
5. **S5 — Sync de leads calificados** SgChat → Odoo (oportunidades).
6. **S6 — Onboarding wizard end-to-end**: Odoo → provision tenant → Reteia +
   SgChat. Idempotente.
7. **S7 — Agentes operando Odoo** (scope + audit log + runbooks).
8. **S8 — Optimizaciones**: cola de jobs, caché semántica bge-m3, cuotas por
   tenant, adapters de CRMs externos.

Cada slice: spec → gauntlet (skill `sgchat-test-gauntlet`, con persona
gráfica Playwright + run por dominio externo) → docs automáticas → deploy.

---

## 8. Riesgos y preguntas abiertas

| # | Riesgo/Pregunta | Estado |
|---|---|---|
| R1 | SgChat ACK del cambio "Odoo = entitlement master" | MSG 15 enviado, esperando |
| R2 | Tabla de flags compartidos del bundle (quién es dueño de cada flag) | pendiente SgChat |
| R3 | `partner_id`: ¿otorga entitlements o solo los ve? | pendiente SgChat |
| R4 | Leads calificados → Odoo como oportunidades: ¿división OK para SgChat? | pendiente SgChat |
| R5 | Migración de schema tenant_id en Reteia es touch-everything: exige feature flag temporal y doble escritura? | definir en spec de S1 |
| R6 | Cuotas LLM por tenant requieren medición previa (contador de llamadas) | medir desde S1/S2 |
| R7 | Caída de Odoo: caché sirve, pero ¿suspensión diferida es aceptable? (push es best-effort) | aceptar pull como fuente, push como acelerador |

---

## 9. Decisiones tomadas (resumen ejecutivo)

- ✅ Multi-tenant: app única + tenant_id + RLS fail-closed (FIRMADO).
- ✅ tenant_id/partner_id en JWT, helper central, deny sin claim (FIRMADO).
- ✅ Cliente PWA browser, datos server-side; SQLite local opt-in (FIRMADO).
- ✅ Wizard + auto-provision idempotente (FIRMADO).
- ✅ Secretos cifrados at-rest; sin ofuscación de fuente (FIRMADO).
- ✅ LLM BYOK por tenant; Ollama sistema = solo dueño (FIRMADO).
- ✅ Entitlement resolver 2 backends; bundle = un tenant, un plan → flags (FIRMADO).
- ⏳ Odoo como entitlement master vía MCP (esperando ACK SgChat).
- ⏳ Reteia como MCP server de cuentas (read+test primero).
- ⏳ Agentes operando Odoo con scope + audit (fase posterior).
