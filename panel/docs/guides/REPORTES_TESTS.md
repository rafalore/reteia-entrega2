---
title: Reportes De Tests Y Cobertura
description: Esta funcionalidad permite ejecutar el suite de tests del panel, recolectar la cobertura de código en formato texto y LCOV, y persistir los resultados para…
audience: user
tags: [guides, reportes, tests, cobertura]
last_verified: 2026-11-12
status: draft
---
> [!INFO]
> Guía de usuario para el módulo de reportes de tests y cobertura del panel Reteia.

# Reportes de tests y cobertura

Esta funcionalidad permite ejecutar el suite de tests del panel, recolectar la cobertura de código en formato texto y LCOV, y persistir los resultados para compararlos históricamente. También detecta tests inestables (*flaky*) y muestra la tendencia de cobertura.

## Índice

- [Resumen](#resumen)
- [Permisos](#permisos)
- [Ejecutar un reporte desde la UI](#ejecutar-un-reporte-desde-la-ui)
- [Interpretar el reporte](#interpretar-el-reporte)
- [Tendencia de cobertura y tests inestables](#tendencia-de-cobertura-y-tests-inestables)
- [API JSON](#api-json)
- [Archivos generados](#archivos-generados)
- [Ejecución manual](#ejecución-manual)
- [Solución de problemas](#solución-de-problemas)

## Resumen

- La entrada principal de administración es `/admin/reports/tests`.
- Desde allí se puede lanzar una ejecución completa con `bun test --coverage`.
- Cada ejecución genera:
  - un registro en la tabla `test_reports` de SQLite,
  - un reporte HTML persistente en `panel/reports/test-report-<id>.html`,
  - un archivo LCOV persistente en `panel/reports/test-report-<id>.lcov` cuando la cobertura está disponible.
- Los reportes se sirven bajo `/reports/test-report-<id>.html` y `/reports/test-report-<id>.lcov` protegidos por el permiso `test_reports.view`.

## Permisos

El módulo utiliza dos permisos RBAC:

| Permiso | Descripción | Roles por defecto |
|---|---|---|
| `test_reports.view` | Ver reportes, tendencia y descargar HTML/LCOV. | `admin`, `developer`, `viewer` |
| `test_reports.manage` | Ejecutar tests y eliminar reportes. | `admin`, `developer` |

Para modificar los permisos por rol, editá `src/rbac-catalog.ts`.

## Ejecutar un reporte desde la UI

1. Iniciá sesión en `/admin` con un usuario que tenga `test_reports.manage`.
2. Navegá a **Reportes de tests** en el menú *Administrar* (o directamente a `/admin/reports/tests`).
3. Presioná el botón **Ejecutar tests ahora**.
4. El sistema ejecuta `bun test --coverage --coverage-reporter=lcov --coverage-reporter=text` desde la raíz de `panel/`.
5. Al finalizar, se redirige automáticamente al detalle del nuevo reporte.

> [!WARNING]
> La ejecución completa del suite puede tardar varios minutos dependiendo de la cantidad de tests. No cerrés la pestaña hasta que termine.

## Interpretar el reporte

La pantalla de detalle muestra:

- **Estado**: `OK`, `Fallas` o `Error`.
- **Pass / Fail / Skip**: cantidad de tests en cada estado.
- **Cobertura**: porcentaje promedio entre funciones y líneas.
- **Duración**: tiempo total de ejecución.
- **Cobertura por archivo**: tabla con `% Funcs`, `% Lines` y líneas sin cubrir.
- **Salida**: stdout completo del comando.
- **Stderr**: errores o advertencias, si los hubo.

El reporte HTML se puede descargar o compartir mediante el enlace `/reports/test-report-<id>.html`.

## Tendencia de cobertura y tests inestables

La pantalla de listado (`/admin/reports/tests`) incluye dos secciones adicionales:

- **Tendencia de cobertura**: gráfico simple con los últimos 20 puntos de cobertura promedio y cobertura de líneas.
- **Tests inestables**: tests que aparecieron como `pass` y `fail` en ejecuciones recientes, ordenados por cantidad de fallos. Se consideran las últimas 10 ejecuciones.

## API JSON

Todos los endpoints requieren sesión activa y el permiso `test_reports.view` (lectura) o `test_reports.manage` (escritura/eliminación).

| Método | Ruta | Permiso | Descripción |
|---|---|---|---|
| GET | `/admin/api/reports/tests` | `test_reports.view` | Listar reportes paginados (`limit`, `offset`). |
| POST | `/admin/api/reports/tests/run` | `test_reports.manage` | Ejecutar tests y devolver el reporte creado. |
| GET | `/admin/api/reports/tests/:id` | `test_reports.view` | Obtener un reporte por ID. |
| DELETE | `/admin/api/reports/tests/:id` | `test_reports.manage` | Eliminar un reporte y sus archivos. |
| GET | `/admin/api/reports/tests/trend` | `test_reports.view` | Puntos de tendencia (`?points=20`). |
| GET | `/admin/api/reports/tests/flaky` | `test_reports.view` | Tests inestables (`?recent=10`). |

Ejemplo de respuesta de listado:

```json
{
  "success": true,
  "reports": [
    {
      "id": 42,
      "status": "success",
      "passed": 150,
      "failed": 0,
      "skipped": 3,
      "coverage_percent": 78.45,
      "html_report": "/reports/test-report-42.html",
      "lcov_report": "/reports/test-report-42.lcov",
      "started_at": "2026-08-23T20:00:00.000Z"
    }
  ]
}
```

## Archivos generados

Los archivos se guardan en `panel/reports/`:

- `test-report-<id>.html` — versión HTML del reporte.
- `test-report-<id>.lcov` — cobertura en formato LCOV.
- `coverage-<timestamp>/` — directorio temporal de cobertura generado por Bun.

Al eliminar un reporte desde la UI o la API, los archivos HTML y LCOV asociados también se borran.

## Ejecución manual

Si preferís ejecutar los tests fuera de la UI, podés correr directamente:

```bash
bun test --coverage --coverage-reporter=lcov --coverage-reporter=text
```

Para persistir el resultado en el panel, usá la API:

```bash
curl -X POST https://panel.ejemplo.com/admin/api/reports/tests/run \
  -H "Cookie: <tu cookie de sesión>"
```

## Solución de problemas

| Síntoma | Posible causa | Solución |
|---|---|---|
| El botón *Ejecutar tests* no aparece | El usuario no tiene `test_reports.manage`. | Asignar el permiso en `src/rbac.ts`. |
| Cobertura muestra `0` o `-` | El runner no pudo generar la tabla de cobertura. | Revisá que `bun test --coverage` funcione localmente. |
| Error al ejecutar | Algún test falla o el proceso no encuentra `bun`. | Corré `bun test` manualmente y revisá los logs. |
| Los archivos `/reports/...` devuelven 404 | No existe el archivo o el usuario no tiene `test_reports.view`. | Verificá permisos y el directorio `panel/reports/`. |
| Tendencia con picos repentinos | Dos ejecuciones con el mismo `started_at` ordenadas por ID. | El sistema ordena por `started_at` e `id`; evitá lanzar varias ejecuciones exactamente al mismo milisegundo. |
