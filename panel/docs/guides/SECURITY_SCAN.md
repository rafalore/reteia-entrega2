---
title: Escáner De Seguridad De Dependencias
description: El panel incluye un escáner que revisa los paquetes de JavaScript declarados en package.json contra bases de datos de vulnerabilidades públicas. El objetivo es…
audience: user
tags: [guides, security, scan, escaner, seguridad, dependencias]
last_verified: 2026-11-12
status: draft
---
> [!INFO]
> Esta guía explica cómo ejecutar el **escáner de vulnerabilidades de dependencias** y cómo interpretar sus resultados.

# 🔍 Escáner de seguridad de dependencias

El panel incluye un escáner que revisa los paquetes de JavaScript declarados en `package.json` contra bases de datos de vulnerabilidades públicas. El objetivo es detectar dependencias desactualizadas o con advisories conocidos antes de que lleguen a producción.

## ¿Qué revisa el escáner?

- Las dependencias de producción y desarrollo de `package.json`.
- Advisories de seguridad publicadas en GitHub Advisory Database (vía `bun audit`).
- Si `bun audit` no está disponible, consulta la API pública de [OSV.dev](https://osv.dev) como respaldo.

## Severidades

| Severidad | Acción recomendada |
|---|---|
| **Critical** | Atender de inmediato. Puede haber exploit público o impacto grave. |
| **High** | Programar fix dentro de pocos días. |
| **Moderate** | Evaluar riesgo según el componente afectado. |
| **Low / Info** | Revisar en la próxima ventana de mantenimiento. |

> [!WARNING]
> El escáner no reemplaza un pentest manual ni un análisis de código estático, pero es la primera línea de defensa del supply chain.

---

## Cómo ejecutar el escaneo desde la UI

1. Entrá al panel con un usuario que tenga el permiso `security.view`.
2. Andá a **Configurar → Seguridad → Seguridad** (`/admin/security`).
3. En la card **Escáner de dependencias** hacé clic en **Ver reporte**, o entrá a **Ver eventos** en la card **Eventos de seguridad**.
4. En `/admin/security/scan` vas a ver el último reporte generado.
5. Para volver a escanear, hacé clic en **Ejecutar scan**.

> [!TIP]
> Si tu rol tiene el permiso `security.manage`, también verás el botón **Ejecutar scan + fix**, que intenta actualizar las dependencias con `bun update` después del escaneo.

---

## Cómo ejecutar el escaneo desde la terminal

```bash
cd /home/claude/comway-FINAL/panel
bun run scripts/audit-dependencies.ts
```

Con intento automático de corrección:

```bash
bun run scripts/audit-dependencies.ts --fix
```

### Códigos de salida

| Código | Significado |
|---|---|
| `0` | No se encontraron vulnerabilidades HIGH/CRITICAL. |
| `1` | Se encontraron vulnerabilidades HIGH/CRITICAL (útil para fallar CI). |
| `2` | Error inesperado durante el escaneo. |

---

## Dónde se guarda el reporte

El reporte JSON se guarda en:

```
database/security/dependency-audit.json
```

Contiene:

- `generatedAt`: fecha y hora ISO del escaneo.
- `scanner`: fuente usada (`bun-audit`, `osv-fallback` o `mixed`).
- `summary`: conteo por severidad y si se aplicó `--fix`.
- `vulnerabilities`: lista detallada con paquete, versión afectada, título, severidad, CVE/GHSA y URL del advisory.

---

## Notificaciones

Cada vez que el escaneo detecta vulnerabilidades **HIGH** o **CRITICAL**, el panel crea una notificación interna con un enlace directo a `/admin/security/scan`. Podés verla en el centro de notificaciones del panel (`/admin/notifications`).

---

## Cómo actuar ante un hallazgo

1. Abrí el advisory desde la URL del reporte.
2. Verificá si la vulnerabilidad afecta el código que realmente usás (muchas veces es un path no exploitable).
3. Si hay una versión corregida:
   - Usá **Ejecutar scan + fix** o `bun update` manualmente.
   - Revisá `package.json` y `bun.lock`.
   - Corré `bun test` y `bun run build` antes de desplegar.
4. Si no hay versión corregida:
   - Evaluá si podés reemplazar el paquete.
   - Considerá un workaround o mitigación a nivel de infraestructura (WAF, reverse proxy, etc.).

---

## Tests de seguridad automáticos

El panel también ejecuta smoke tests de seguridad en `src/security-smoke.test.ts`:

- Login sin token CSRF es rechazado.
- Login con campo honeypot completado es bloqueado.
- Headers de seguridad están presentes.
- Rate limiting activa después de intentos fallidos.
- Payloads grandes son rechazados.
- IP allowlist bloquea IPs no autorizadas.

Podés correrlos con:

```bash
bun test src/security-smoke.test.ts
```
