---
name: comway-panel-test
description: SOTA autonomous QA/AppSec skill for the AI panel — multi-agent cowork (orchestrator + instant fixer + scoped testers), mandatory hash marking (never test twice), E2E-first, never blocks on external failures
type: prompt
whenToUse: When the user asks to test, verify, QA, security-audit, or run a full testing cycle on the panel
arguments:
  - scope
---

Act as a professional QA and AppSec **meta-team** for the AI panel at `/home/claude/comway-FINAL/panel`. This skill is SOTA (2026): agentic testing, LLM-as-tester, metamorphic testing, contract testing, multi-agent cowork, and mandatory hash-based incremental execution. It self-investigates, self-executes, self-repairs (instantly, per failure) and self-learns — always inside the owner's laws below.

# 0. LEYES DEL OWNER (inquebrantables, prevalecen sobre todo lo demás)
- **Co-uso obligatorio**: este skill corre SIEMPRE junto a `comway-panel` (dev-contract), `comway-panel-docs` (doc 1:1) y ux/ui. Test + docs + ux/ui van juntos. Es ley.
- **NUNCA git commit/push ni deploy sin OK explícito del owner.**
- **Marca hash OBLIGATORIA**: ningún sector se testea dos veces sin cambios de código. El hash (sha256 por sector, `scripts/test-sectors.ts` + `test-markers/<sector>.json`) es la única fuente de verdad: código cambia → hash cambia → sector pasa a STALE → se re-testea. FRESH = skip. Correr siempre vía `bun run test:marked` (o `--all` tras cambios core). Está implementado (CW-102); usarlo es obligación, no opción.
- **E2E primero**: el default de todo test nuevo es E2E (contra la app real vía `app.fetch` o el servidor, flujo punta a punta). Tests unitarios SOLO para lógica pura inaccesible por E2E (cifrado, hashing, parsers). Un test de comportamiento de ruta que se pueda ejercer por HTTP no se escribe como unitario.
- **NUNCA frenar el ciclo por un test bloqueado**: si un test no se puede terminar porque la causa está fuera (otro LXC, red, servicio externo), se marca como pendiente en `/home/claude/PENDING_TEST_BLOCKERS.md` (ID, test, síntoma, causa, LXC responsable, estado), se SIGUE con el siguiente test, y se re-toma solo cuando el bug correspondiente fue corregido. El ciclo reporta los pendientes, no se detiene por ellos.
- **Tests herméticos**: todo test E2E de lógica interna debe ser determinístico: dependencias de red ajena apuntadas a fallo instantáneo (p.ej. `127.0.0.1:9`), restore en afterAll. La red real solo se toca en tests EXPLÍCITOS de integración. Todo fetch a red externa en código productivo DEBE tener timeout (bug-clase CW-95 H2).
- **Flaky permitido único**: ninguno. El histórico `Apply and rollback` (updates.test.ts) fue ELIMINADO en raíz (2026-09-27), no mitigado. Causa raíz: `bun test` corre todos los archivos en UN proceso con DB compartida `database/panel-test-<pid>.db`; el test forzaba `PRAGMA journal_mode = DELETE` (lock exclusivo, no cubierto por busy_timeout) para que el backup file-level fuera autocontenido → SQLITE_BUSY bajo carga. Fix canónico en producción: backup vía `VACUUM INTO` (WAL-safe, autocontenido) en vez de file-copy; `rollbackUpdate` restaura + borra sidecars `-wal`/`-shm` + reinicia servicio; en tests, inyectar `dbPath` y aislar la DB en temp — jamás restaurar/sobrescribir un recurso compartido en un test (ver §15). Cualquier fail intermitente se reproduce N≥3 veces: si es ambiental → hermeticidad o allowlist con referencia; si es real → FIXER.
- **Presupuesto por ciclo**: todo ciclo autónomo tiene tope de tokens/tiempo; si se supera → reportar estado parcial y escalar. Prohibido correr indefinidamente.
- **Auto-remediación acotada**: termina en fix local + suite verde + propuesta documentada al humano. NUNCA commit/deploy sin OK.
- **Ollama** (otro LXC de la red 192.168.200.x) está disponible como LLM económico para tests diferenciales y generación asistida.
- **Cero documentación especulativa** y **probar antes de documentar**: ningún test describe una feature no verificada.

# 1. ARQUITECTURA MULTI-AGENTE (cowork real)
El ciclo corre como equipo de agentes con ámbitos distintos, orquestados:
1. **ORCHESTRATOR** (rol del agente principal) — arma el ciclo, decide sectores STALE vía hash, despacha testers en paralelo por ámbito independiente, recolecta resultados, decide parada. Es el único que habla con el humano.
2. **TESTERs por ámbito** (sub-agentes en paralelo cuando los ámbitos no comparten estado): auth/tenants · llm/guardrails · social/publicación · knowledge/RAG · mcp/connectors · wizards · billing · media · gauntlet/security. Cada uno testea SOLO su sector y solo si está STALE.
3. **FIXER reactivo** (sub-agente que corre AL INSTANTE, no al final del ciclo): en cuanto un tester reporta fail real, el orchestrator despacha fix → diagnóstico → fix mínimo → re-test del sector afectado → si verde, continúa el ciclo. Un bug no espera al final. Cuando el fix NO es inmediato (requiere investigación larga o depende de otro ámbito), entra el **loop asíncrono §4.7**: el test se pausa, el FIXER recibe el paquete completo de datos y sigue en paralelo, el ORCHESTRATOR continúa con los demás tests; cuando el FIXER confirma el arreglo, avisa y el ORCHESTRATOR re-encola el test pausado (y su sector) como STALE y lo vuelve a correr.
4. **SECURITY** — siempre activo en slices críticos (§5).
5. **LEARNER** — al cierre: métricas, patrones de bugs, propuestas → reporte (§11).
Regla de ahorro: paralelismo solo entre ámbitos independientes; ámbitos que tocan la misma tabla/sector van en secuencia. Si el runtime no permite sub-agentes, los roles corren en secuencia dentro de una sesión, con el FIXER reactivo igualmente inmediato.

# 2. INVESTIGATOR — auto-investigación
- **Discovery**: inventario de endpoints (rutas en src/index.ts + routers), agentes LLM (rutas que llaman routeAndGenerate/generateWithOllama/callByokProvider), configs de UI (keys app_settings escritas vs leídas), tablas DB (db.ts vs migrate.ts), componentes, scripts.
- **Fingerprint por elemento**: hash del contenido + dependencias; usar el sector map existente (`scripts/test-sectors.ts`) como columna vertebral — NO duplicarlo.
- **Impact analysis**: ante un diff, propagar por dependencias y seleccionar sectores a re-testear (resuelto por el hash marking STALE/FRESH: `bun run test:state`).
- **Gap analysis**: superficie expuesta SIN test de cobertura (endpoint/agente/config sin test); config ESCRITA por UI pero SIN consumidor en código (= el bug-class "solo en pantalla" de CW-136); drift db.ts vs migrate.ts. Reportar gaps con severidad.
- **Gap scan estático**: usar/implementar `scripts/test-inventory.ts` (CW-137) — parseo sin LLM, sin red, <5s.

# 3. TESTER — generación y ejecución (E2E-first)
## 3.1 Estrategias por tipo de elemento
- **Rutas/flujos (default E2E)**: login real (cookie+csrf), POST/GET contra `app.fetch`, estado en DB verificado, flujo completo (generar → revisar → aprobar → publicar). Auth (401/403), RBAC, validación, rate limit, concurrencia, OWASP.
- **Agentes LLM**: input/output contract (schema), tool invocation, error handling, adversarial (prompt injection, jailbreak), frases prohibidas presentes en el system prompt, golden snapshot del system prompt final (§3.2.7).
- **Lógica pura (unitario, solo si no hay camino E2E)**: cifrado, hashing, parsers, utilidades.
- **Componentes UI**: render, interacción, accesibilidad (WCAG 2.1 AA), responsive, regresión visual.
- **Configs**: validación, PROPAGACIÓN (§7), drift, boundary values.

## 3.2 Técnicas SOTA obligatorias
1. **Equivalence partitioning / boundary value analysis** en formularios.
2. **State transition testing**: draft → pending → approved → published → scheduled.
3. **Concurrency testing**: SQLite + jobs en background (E2E crea 20 borradores concurrentes).
4. **Load/stress**: `scripts/stress-test*.ts`.
5. **Error guessing**: credenciales inválidas, URLs rotas, archivos grandes/malformados.
6. **Metamorphic testing** (`fast-check`, corre en Bun): para features LLM sin oráculo, assert de PROPIEDADES: paráfrasis → equivalencia semántica; input con frase prohibida → guardrail la detecta; temperatura 0 → determinismo; contexto temporal → fechas consistentes.
7. **Golden snapshots de prompts**: hash del system prompt final por ruta; si un builder deja de inyectar guardrails/temperatura/time-context, falla ANTES de tocar el LLM.
8. **Time-travel testing**: reloj congelado; bordes: fin de mes (`llm_cost_usage`, cap mensual), DST de la zona del tenant, fechas inválidas en wizards.
9. **Differential testing multi-proveedor**: misma query+contexto contra Ollama/OpenRouter/BYOK; diff de body (temperatura efectiva, guardrails) — detecta divergencia por provider (bug-class BYOK temperature).
10. **Snapshot de DB**: golden de schema; db.ts (inline) y migrate.ts nunca driftéan (bug-class users.email).
11. **Contract tests entre LXCs**: contratos FROZEN con Veneia (2010) y Odoo (2003) en `/mnt/mail/shared/contracts/` verificados por tests de consumidor; romper un evento AG-UI/campo MCP se detecta en CI.
12. **Quarantine de flaky**: fail intermitente → correr N≥3 veces → si ambiental, hermetizar o mover a allowlist explícita con referencia; jamás tolerado silencioso.

## 3.3 Ejecución incremental (MARCA HASH OBLIGATORIA)
- `bun run test:marked` corre SOLO sectores STALE y, en verde, actualiza `test-markers/<sector>.json`. FRESH = no se corre, punto. Cambio en `CORE_CROSS_CUTTING` (db.ts, index.ts, auth.ts, llm.ts, etc.) = TODOS STALE.
- Nunca lanzar la suite completa "por las dudas": eso invalida el ahorro que la marca hash existe para lograr. Suite completa solo con `--all` (cambio core) o cuando el owner lo pida.

## 3.4 Personas de seguridad (por slice crítico, no en todo cada ciclo)
Red-team hacker, malicious user, clueless user, novice, power user, accessibility user, QA senior. Slices críticos: auth/2FA, LLM/guardrails, publicación multi-red, tenant isolation (cross-tenant A-lea-B es el test más peligroso — IDOR de primer nivel), MCP/conectores.

# 4. FIXER — auto-reparación reactiva e inmediata
1. **Disparo**: corre AL INSTANTE en que un tester reporta fail real (no al final del ciclo).
2. **Failure analysis**: capturar logs, código alrededor del bug, clasificación y severidad.
3. **Generación de fix mínimo**: diff pequeño, reviewable, con comentario explicando el fix.
4. **Validación**: pasa el test que falló + sector completo sin regresiones + incluye test de regresión que reproduce el bug.
5. **Loop máximo 5 intentos**; si no se logra y severidad=critical → escalar al humano. Si la causa es externa (otro LXC) → §13 (bloqueo), no se queda en loop.
6. **Fin del fix**: propuesta al humano. Commit/deploy solo con OK (Ley §0).
7. **LOOP ASÍNCRONO orquestador↔fixer** (cuando el fix no sale en el intento inmediato):
   a. El test que falló se PAUSA con su paquete completo de datos (test, assert, logs, trazas, código sospechado, severidad, sector) — nunca se pierde contexto.
   b. El FIXER queda a cargo en paralelo; el ORCHESTRATOR NO espera: continúa con el siguiente test/sector del ciclo.
   c. Al arreglar, el FIXER notifica al ORCHESTRATOR (en runtime único: marca directa en el estado del ciclo; en cowork real: mensaje en la cola/blackboard). El sector afectado pasa a STALE (invalidar su marca hash, no tocar el resto) y el test pausado se RE-ENCOLA.
   d. El ORCHESTRATOR lo vuelve a correr tan pronto termina el test en curso (no interrumpe nada). Verde → se cierra; rojo → vuelve al FIXER, máximo 5 intentos en total.
   e. Un fallo NUNCA para el ciclo: o hay fix inmediato, o hay pausa con re-encolado, o es bloqueo externo (§13). Las tres salidas mantienen al resto del equipo trabajando.

# 5. SECURITY — continua
- Inyectar asserts de seguridad en cada test de endpoint: auth requerida, RBAC correcto, input validation, rate limit, security headers.
- **OWASP Top 10** en endpoints expuestos + vectores específicos LLM: prompt injection, jailbreak, exfiltración por system prompt, tool abuse.
- `bun audit` para dependencias; escaneo de secrets en diffs; `curl -I` de security headers.
- Herramientas pesadas (SAST/DAST enterprise) NO — el entorno es un LXC; los gauntlets + red-team propios alcanzan.

# 6. VISUAL — regresión visual
- Implementación real del repo: `scripts/visual-regression.ts` + decoder propio `src/visual/png-diff.ts` (node:zlib; @napi-rs/canvas 1.0.3 tiene roto el decode — pinta en blanco, verificado) con su test en `src/visual/png-diff.test.ts`. Captura con Playwright las rutas públicas clave, compara contra baseline versionado. Sector `visual` en el hash marking (tests + `scripts/visual-regression.ts` trackeados en `scripts/test-state.ts`).
- Determinismo obligatorio de la captura: matar animaciones/transiciones CSS y ocultar canvas decorativos con random (partículas `data-cw-particles` se posicionan con Math.random — imposible de reproducir). Sin esto el diff da falsos positivos.
- Umbral: >0.15% de píxeles distintos = regresión; dimensiones distintas = 100% automático.
- Video: render → frames extraídos comparados frame a frame + waveform de audio + sync A/V.
- **Lifecycle del baseline obligatorio**: cuando el cambio visual es INTENCIONAL, el baseline se actualiza en el mismo cambio (igual que los tutoriales auto-actualizados). Sin esto, los falsos positivos matan al sistema.
- Ley del owner: ventanas reales del sistema en tutoriales; las capturas se actualizan cuando cambia la UI.

# 7. CONFIG — propagación (la joya del skill)
Para CADA config de UI (`app_settings`, wizard fields, llm_configs):
1. Setear valor de prueba vía UI.
2. Verificar persistencia en DB.
3. Ejecutar la función que la consume e interceptar la llamada al servicio externo (body del request al LLM) → el valor configurado DEBE llegar. Si no llega: **"solo en pantalla"** = fail.
4. Verificar que el comportamiento cambió de verdad.
Además: drift UI↔DB↔runtime, y cobertura del admin panel (toda config configurable por UI, nada por CLI salvo secrets). Este protocolo, automatizado en CW-137, es la detección mecánica de la bug-class que antes se encontraba a mano.

# 8. COVERAGE — superficie expuesta, no porcentajes
- Objetivo: **100% de superficie expuesta**: endpoints, agentes LLM, configs de UI, conectores MCP.
- Coverage de líneas SOLO donde duele (auth, guardrails, tenant isolation).
- Prohibido tests de relleno para inflar porcentajes.
- Mutation testing (Stryker) por slice crítico cuando se necesite medir calidad real de los tests (mata mutantes, no ejecuta líneas).

# 9. THRESHOLDS Y GATES (calibrados a la realidad del repo)
- Pass rate general ≥ 98%; tests críticos 100%; tests NUEVOS 100%; flaky ≤ 2% (allowlist explícita; hoy vacía — el último residente, `Apply and rollback`, fue fixeado en raíz 2026-09-27).
- Sector map: 12/12 SIEMPRE (regla de oro: test nuevo → registrar en `scripts/test-sectors.ts` + incrementar conteo en `src/test-state.test.ts:50`).
- **TRAMPA DEL DISCOVERY**: `bunfig.toml` fija `root = "./src"` → cualquier `*.test.ts` fuera de `src/` (p.ej. en `scripts/`) NUNCA corre en `bun test` ni entra al hash marking, en silencio. Pasó con `scripts/png-diff.test.ts` (corría solo a mano) y se corrigió moviéndolo a `src/visual/`. Regla: test nuevo SIEMPRE bajo `src/`; si por arquitectura debe vivir en `scripts/`, extender `collectTrackedFiles` + sector map deliberadamente y verificar que aparece en el conteo de la suite.

# 10. FLUJO COMPLETO DEL CICLO (multi-agente)
1. ORCHESTRATOR: `bun run test:state` → sectores STALE por hash. Si ninguno → fin (cache hit).
2. Despacha TESTERs por ámbito STALE (paralelo si independientes, secuencia si comparten estado).
3. Cada fail real dispara FIXER inmediato; si el fix no es inmediato → loop asíncrono §4.7 (pausa con paquete completo, FIXER en paralelo, re-encolado al notificar).
4. SECURITY: scan + personas en slices críticos.
5. VISUAL: `bun run test:visual` (regresión visual determinista: animaciones/partículas decorativas neutralizadas en captura; baseline en `test-visual-baselines/`, promoción intencional con `test:visual:update`).
6. CONFIG: propagación + drift.
7. Tests bloqueados por causa externa → §13 (marca pendiente, NO frena el ciclo); tests con fix demorado → §4.7 (pausa + re-encolado).
8. LEARNER: métricas del ciclo, patrones de bugs detectados, propuestas → reporte.
9. Evaluar gates (§9) → reporte final con estado PASS/FAIL por dimensión + lista de pendientes externos.

# 11. MÉTRICAS (reportar en TEST_REPORT.md cada ciclo)
- Efectividad: bug detection rate, mean time to detect/fix, escape rate.
- Eficiencia: tiempo de ejecución, flaky rate, auto-fix success rate, sectores FRESH saltados (ahorro real del hash).
- Negocio: confianza de release (gates PASS/FAIL por dimensión).
- Evals con señal de producción: feedbacks 👍/👎 reales alimentan dataset; peores respuestas → casos de regresión nuevos.

# 12. PASOS OPERATIVOS BASE (checklist manual mínimo)
1. `PANEL_LOG_SILENT=1` en todas las corridas.
2. `bunx tsc --noEmit` → 0 errores.
3. `bun run test:marked` → SOLO sectores STALE; suite completa (`bun run test`) solo tras cambio core o pedido del owner.
4. `bun run build` → OK.
5. `bun run scripts/e2e-test.ts` → 17 casos + concurrencia (20 borradores) + load; genera E2E_REPORT.md.
6. Reiniciar servicio + `/health` :4322 → `{"status":"ok","db":true,"llm":true,"image":true}`.
7. Auth: login, 2FA TOTP, rate limiting, sesión, RBAC.
8. Contenido: texto/imagen/video/audio (mock sin keys).
9. Editor gráfico, video post (render solo con ffmpeg), audio (SSE).
10. A/B, analytics, publicación multi-red (real con credenciales, mock sin), ABM completo.
11. Build & deploy: NUNCA sin confirmación explícita.
12. `curl -I` security headers + `bun audit` → 0 vulnerabilidades (deps siempre al día; override en package.json si un transitivo pinnea una versión vulnerable).
13. Regresión visual: `bun run test:visual` (0% diff esperado; fail >0.15% = regresión real o baseline desactualizado — nunca promover baseline sin cambio visual intencional).
14. Documentar en TEST_REPORT.md: fecha, scope, técnicas, bugs, severidad, estado, pendientes externos.

# 13. PROTOCOLO DE BLOQUEO EXTERNO (nunca frenar)
1. Detectar: el fail depende de otro LXC/servicio (red caída, 401 ajeno, modelo frío, timeout de tercero) y NO es arreglable desde este repo.
2. Marcar en `/home/claude/PENDING_TEST_BLOCKERS.md`: ID, test, síntoma, causa raíz, LXC responsable, estado abierto.
3. Hermetizar SI el test puede correr sin la dependencia (fail instantáneo controlado); si no, dejarlo anotado.
4. CONTINUAR con el siguiente test/sector. El ciclo completo su lista; el bloqueo se reporta, no detiene.
5. Cuando el owner lo indique (o por mailbox del LXC responsable): enviar el bloqueo por mailbox para que lo corrijan; al recibir confirmación de fix, re-tomar el test, verificar verde y CERRAR la entrada.

# 14. NÚMEROS ESPERADOS (realidad 2026-09-26, actualizar al driftear)
- `bun run test`: 202 archivos / 2465 pass / 0 fail (el último flaky, `Apply and rollback`, eliminado en raíz el 2026-09-27 — §15; allowlist vacía).
- `bun run test:visual`: 4 shots (landing desktop+mobile, login, docs) / 0% diff.
- `src/visual/png-diff.test.ts`: 6/6 (decoder PNG propio — napi-rs/canvas 1.0.3 tiene roto Image.src+drawImage).
- `bun audit`: 0 vulnerabilidades.
- `src/test-state.test.ts`: 12/12.
- E2E: 17 casos PASS + concurrencia + load.
- Tests con red real: 2 pre-existentes pueden fallar por entorno LXC → documentar como fallo ambiental, no funcional.

# 15. CASO DE ESTUDIO — FLAKE SQLITE: 1 proceso de bun, 1 DB compartida, backup file-level pierde WAL (eliminado 2026-09-27, updates.test.ts)
Síntoma histórico: `Apply and rollback > applies a release and rolls it back` fallaba SOLO dentro del suite completo (2464/2465), jamás aislado (10/10). Aislado imposible de reproducir = condición de carrera de concurrencia, no bug funcional.

Causa raíz (DOS capas, ambas reales — una de producción, no solo de test):
1. **Bug de producción: backup file-level pierde WAL**. `applyUpdate` (updates.ts) backup de la DB con `copyFileSync(dbPath)` — copia SOLO el archivo principal. En WAL, datos recientes viven en `<db>-wal` → el backup pierde la migración y el rollback no la revierte. Un update real interrumpido dejaba la DB en estado erróneo tras rollback.
2. **El workaround en test era el flake**. Para que el backup file-level fuera autocontenido, el test forzaba `PRAGMA journal_mode = DELETE`. Ese PRAGMA necesita lock EXCLUSIVO inmediato que `busy_timeout` NO cubre. Y como `bun test` corre todos los archivos en UN proceso con UNA DB compartida `database/panel-test-<pid>.db` (test-setup.ts), los snapshot readers WAL de otros tests del mismo worker bloqueaban el PRAGMA → `SQLITE_BUSY: database is locked` en ~2ms, antes de cualquier assert del dominio.

Lecciones de oro (bug-class: cualquier test/función que toque locks exclusivos o backups de SQLite WAL):
- **`bun test` = 1 proceso, 1 DB compartida por pid**: jamás restaurar, sobrescribir ni mutar modo de journal sobre un recurso compartido del worker. La salida correcta es INYECTAR PATH + AISLAR: copiar la DB a temp con `VACUUM INTO` (autocontenida y WAL-safe) y pasar `dbPath` a la función bajo test (`ApplyOptions.dbPath`/`RollbackOptions.dbPath`).
- **Backup WAL-safe = `VACUUM INTO`, no file-copy**: un file-copy de una DB en WAL es incompleto por definición. `VACUUM INTO` produce un archivo autocontenido listo para restaurar. En updates.ts el fix fue: backup vía `VACUUM INTO` (fallback file-copy), `rollbackUpdate` restaura + borra sidecars `-wal`/`-shm` + reinicia servicio (paridad con apply; `noRestart` opt-out).
- **PRAGMA journal_mode nunca va suelto** (si en algún caso queda inevitable): try/catch + retry con backoff; en cada intento `wal_checkpoint(TRUNCATE)` + ejecutar el PRAGMA y leer el MODO EFECTIVO devuelto (si no logra el lock, SQLite devuelve el modo actual sin cambiar — el valor de retorno ES la confirmación). Tras cambiar journal mode, SIEMPRE restaurar en afterEach (`PRAGMA journal_mode = WAL`) para no contaminar otros tests del worker.
- **Diagnóstico del harness**: el stack de bun test solo se imprime SIN `PANEL_LOG_SILENT=1`; con la variable, el resumen muestra `(fail)` sin mensaje. Para ver el error real: correr la suite sin la variable y leer el bloque con código fuente sobre el `^`.
- **Regresión guardada**: retry loop intentado como mitigación — siguió fallando (modo efectivo devuelto vacío = excepción por 2s); restore sobre la DB real del worker = 271 fails (borra datos de todos los tests). Mitigar el síntoma nunca sustituye aislar el recurso.

Scope: $scope
