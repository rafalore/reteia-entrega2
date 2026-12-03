# Investigación SOTA — Workflows autónomos de desarrollo con agentes

**Fecha:** 2026-07-29  
**Tema:** Arquitecturas, herramientas y patrones de seguridad para equipos de agentes de IA que desarrollan software de forma autónoma.

---

## 1. Resumen ejecutivo

Los agentes de codificación autónomos evolucionaron de asistentes de autocompletado a sistemas de "software engineer agentic" capaces de planificar, implementar, testear y debuguear tareas de principio a fin. Los líderes actuales (GPT-5.5, Claude Opus 4.7, Devin 2.0) resuelven entre 45% y 88% de issues reales de SWE-Bench Verified.

Para un panel de administración como el de Comway, lo relevante no es reemplazar al desarrollador humano, sino construir un **workflow de coworkers controlados**: un orquestador que delega tareas específicas a agentes especializados, con guardrails, monitoreo y recuperación automática.

---

## 2. Sistemas representativos

### 2.1 Agentes monolíticos

| Sistema | Característica clave | Aprendizaje |
|---|---|---|
| **Devin (Cognition)** | Primer "AI software engineer" con entorno propio, browser, shell, editor. | Necesita sandbox aislado; riesgo de ejecutar comandos arbitrarios. |
| **Claude Code / Codex CLI** | Terminal-based, iteración interactiva, acceso a archivos y shell. | Ideal para tareas puntuales; requiere supervisión humana. |
| **SWE-agent** | Agent-Computer Interface (ACI) optimizada para editar archivos y navegar repos. | Buena referencia para diseñar herramientas de edición segura. |
| **OpenHands** | Plataforma open-source multi-agent con evaluación y benchmarks. | Base sólida para orquestación y testing. |

### 2.2 Arquitecturas multi-agente

| Patrón | Descripción | Uso recomendado |
|---|---|---|
| **Swarm** | Agentes con routing propio, se delegan tareas entre sí. | Flujos dinámicos, pero difícil de auditar. |
| **Supervisor** | Un agente central coordina agentes especializados. | Mejor para producción: trazabilidad y control. |
| **Híbrido** | Supervisor + especialistas + watchdog externo. | Recomendado para Comway. |

Fuente: [Swarm vs. Supervisor: Multi-Agent Architecture Guide](https://www.augmentcode.com/guides/swarm-vs-supervisor)

---

## 3. Componentes necesarios

### 3.1 Orquestador (Supervisor)
- Recibe tareas en lenguaje natural.
- Divide en subtareas.
- Asigna a agentes especializados.
- Valida resultados antes de aplicar cambios.
- Guarda estado y logs de cada ejecución.

### 3.2 Agentes especializados (coworkers)

| Rol | Responsabilidad |
|---|---|
| **Planner** | Divide la tarea en pasos concretos y archivos a modificar. |
| **Coder** | Escribe/edita código siguiendo convenciones del proyecto. |
| **Tester** | Ejecuta tests, detecta errores, propone correcciones. |
| **Reviewer** | Revisa cambios por seguridad, calidad y adherencia a MEMORY.md. |
| **DevOps** | Build, deploy, monitoreo. |

### 3.3 Watchdog / self-healing
- Monitorea heartbeat del servicio.
- Detecta bloqueos, memory leaks, loops infinitos.
- Reinicia el servicio con backoff exponencial.
- Escalación humana tras N intentos fallidos.

Fuente: [AI Agent Self-Healing and Auto-Recovery Patterns](https://zylos.ai/research/2026-02-17-ai-agent-self-healing-auto-recovery/)

### 3.4 Guardrails de seguridad
- **Sandbox:** el agente no puede escribir fuera del directorio del proyecto.
- **Deny-list de comandos:** no `rm -rf`, `git push`, `git reset`, etc.
- **Rate limiting:** máximo de requests/minuto y de costo por sesión.
- **Aprobación humana obligatoria** para acciones destructivas o de alto impacto (deploy, git mutations, cambios en `.env`).
- **Rollback automático** si tests fallan después de aplicar cambios.
- **Diferenciales de cambio:** antes de aplicar, mostrar diff al supervisor.

### 3.5 Memoria y contexto
- `MEMORY.md` y `BACKLOG.md` como fuente de verdad.
- Resumen automático de cada sesión.
- Vector store o resumen condensado para contexto largo.

---

## 4. Benchmarks y validación

- **SWE-Bench Verified:** estándar de la industria para resolver issues reales.
- **Tests de estrés:** carga concurrente sobre endpoints críticos.
- **A/B testing:** comparar variantes de UI o flujos.
- **Human-in-the-loop:** aprobación antes de deploy final.

---

## 5. Plan de implementación recomendado para Comway

### Fase 1 — Fundamentos seguros
1. Watchdog con reinicio automático del panel.
2. Límites de sesión y rate limiting.
3. Auditoría de cambios (quién/qué/cuándo).

### Fase 2 — Framework de coworkers
1. Supervisor interno en el panel.
2. Agentes especializados con prompts maestros.
3. Ejecución paso a paso con checkpoints.

### Fase 3 — Autonomía controlada
1. Tareas predefinidas seguras (generar contenido, actualizar KPIs, etc.).
2. Tareas de código con revisión humana obligatoria.
3. Rollback automático ante fallos.

### Fase 4 — Métricas y mejora continua
1. KPIs del workflow (tiempo por tarea, tasa de éxito, tests pasados).
2. A/B de flujos de agentes.
3. Loop de feedback.

---

## 6. Riesgos y mitigaciones

| Riesgo | Mitigación |
|---|---|
| Agente rompe producción | Sandbox, tests automáticos, rollback, aprobación humana para deploy. |
| Costo descontrolado de API | Rate limits, presupuesto por sesión, modelos locales (Ollama) primero. |
| Loop infinito de correcciones | Timeouts, máximo de iteraciones, watchdog. |
| Fuga de datos | No enviar secrets a LLMs, variables de entorno fuera de contexto. |
| Pérdida de coherencia entre sesiones | MEMORY.md actualizado automáticamente, resumen por sesión. |

---

## 7. Conclusión

La mejor aproximación para Comway no es un agente 100% autónomo sin supervisión, sino un **sistema de coworkers orquestados con guardrails**: el humano define el objetivo, los agentes ejecutan pasos seguros, el supervisor valida, y el watchdog garantiza disponibilidad. La autonomía total queda reservada para tareas de bajo riesgo; las acciones destructivas siempre requieren aprobación.
