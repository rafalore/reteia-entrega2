---
title: Reporte De Tests
description: Ejecutar la suite de tests del panel desde el dashboard, ver totales, pass rate, resultado por archivo, fallos con su mensaje y cobertura de código del último run.
audience: user
tags: [guides, tests, cobertura, qa]
last_verified: 2026-11-12
status: draft
---
> [!INFO]
> Guía de usuario para el reporte de tests del panel Reteia: cómo ejecutar la suite y leer el dashboard con totales, fallos y cobertura.

# Reporte de tests

El **Reporte de tests** (`/admin/test-report`) ejecuta la suite `bun test` del panel y muestra el resultado estructurado de la última corrida: totales (pass/fail/skip), pass rate, resultado por archivo con duración relativa, los mensajes de error de cada fallo y, si la corrida se hizo con `--coverage`, la cobertura de líneas y funciones.

> [!NOTE]
> Existe además un módulo histórico de reportes en `/admin/reports/tests` (guarda corridas en la base de datos con tendencia y detección de tests inestables). El reporte de esta guía es el más simple: siempre refleja **la última corrida** en un JSON local.

## Permisos

- `test_reports.view` — ver el dashboard (lo tienen admin, viewer y developer por defecto).
- `test_reports.manage` — ejecutar la corrida con el botón **Ejecutar tests ahora**.

Sin `test_reports.view` el ítem no aparece en el menú **Administrar**.

## Ejecutar una corrida desde la UI

1. Entrá a `/admin/test-report` (el dashboard simple; el ítem **Administrar → Reportes de tests** del menú abre el módulo histórico en `/admin/reports/tests`).
2. Presioná **Ejecutar tests ahora**. Esto corre `bun test` **completo** de forma sincrónica: la request puede tardar varios minutos. No cierres la pestaña.
3. Al terminar, la página se recarga con el reporte nuevo.

Si otra persona (o vos en otra pestaña) ya disparó una corrida, el panel la bloquea con un *lock* y avisa "Ya hay una corrida en curso" en vez de encolar una segunda.

## Leer el dashboard

- **Badge de antigüedad**: "fresco" si la corrida tiene menos de 24 h; "desactualizado (+24 h)" si es más vieja. Mirá la fecha antes de confiar en los números.
- **Totales**: pass/fail/skip, cantidad de `expect()` calls, archivos y duración total.
- **Pass rate**: porcentaje de tests ejecutados que pasaron, con barra de color (verde ≥ 95 %, naranja ≥ 80 %, rojo < 80 %).
- **Resultado por archivo**: top 50 por duración, con barra relativa. Los archivos con fallos se marcan en rojo y su contador de fail lleva badge.
- **Cobertura**: si la corrida usó `--coverage`, totales de % líneas y % funcs más el detalle por archivo (top 20). Si no, la tarjeta indica que no se recolectó.
- **Fallos**: cada test fallado con su archivo, nombre y el mensaje de error completo (sin los code frames de Bun).

## Ejecución manual (CLI)

Desde `panel/` podés correr el mismo runner que usa la UI:

```bash
# Suite completa (sobrescribe data/test-report.json)
bun scripts/test-report.ts

# Un sector, con cobertura
TEST_PATH="src/compliance.test.ts src/uploads.test.ts" bun scripts/test-report.ts --coverage
```

- `TEST_PATH` (o los paths sueltos como argumentos) limita qué archivos corre.
- `--coverage` (o `TEST_COVERAGE=1`) agrega la tabla de cobertura al reporte.
- El exit code del script es el de `bun test`: **1 si hay tests fallados**, pero el JSON se guarda igual. Eso es esperado: el reporte existe precisamente para mostrar los fallos.
- `TEST_TIMEOUT_MS` ajusta el timeout (default 10 minutos).

## Archivos generados

- `panel/data/test-report.json` — última corrida estructurada. El directorio `data/` no se versiona.
- `panel/data/test-report.lock` — lock de la corrida en curso; se borra solo al terminar.

## Solución de problemas

- **"Todavía no hay corridas registradas"**: todavía no se ejecutó ninguna corrida desde la UI o la CLI. Presioná **Ejecutar tests ahora**.
- **El badge dice "desactualizado"**: la última corrida tiene más de 24 h; ejecutá una nueva antes de sacar conclusiones.
- **La corrida desde la UI tarda mucho**: es `bun test` completo en caliente; para un sector puntual usá `TEST_PATH` por CLI.
- **Quedó el aviso de corrida en curso sin terminar**: si el proceso murió a mitad de camino, puede quedar un lock huérfano en `panel/data/test-report.lock`; borralo a mano y volvé a intentar.
