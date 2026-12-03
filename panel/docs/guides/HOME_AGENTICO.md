---
title: Home agéntico (asistente de la portada)
description: Activá el home agéntico: tarjetas de estado, chat con tus datos reales y un brief proactivo de cada mañana. Qué puede y qué no puede hacer el asistente, límites y seguridad.
audience: admin
tags: [guides, home, agentico, wizard, chat, brief, cw-138]
last_verified: 2026-11-12
status: verified
---
# 🏠 Home agéntico

El **home agéntico** convierte la portada del panel (`/admin/home`) en un centro de comando: tarjetas con el estado real de tus cuentas, un chat embebido que responde preguntas en lenguaje natural usando tus datos, y un brief proactivo de cada mañana. El módulo `home_agentico` viene **apagado por defecto**: sin activar, la portada queda exactamente igual y el chat no se expone (fail-closed: la ruta de chat responde 404).

## Qué hace

- **Tarjetas de estado**: una por módulo activo del tenant — publicaciones de hoy, cuentas de redes con problema, próximas salidas del calendario, pendientes del inbox social y leads nuevos (con CRM activo). Cada tarjeta tiene un link a su módulo y un botón «Preguntar al asistente» que carga la pregunta en el chat.
- **Chat embebido**: escribís una pregunta y el asistente planifica y ejecuta herramientas de **solo lectura** del catálogo del home (resumen del día, estado de cuentas, inbox, leads, calendario). Las herramientas que escriben (crear borradores) devuelven siempre una **propuesta con aprobación humana**: nada se publica ni se envía solo.
- **Brief de cada mañana**: un resumen proactivo generado a la hora que elijas (`home_brief_hour`, default 8:00, hora local del panel según `panel_timezone`). Se arma con las mismas herramientas de lectura: alertas, cuentas con problema, pendientes, próximas publicaciones y acciones sugeridas con link directo al módulo correspondiente.
- **Tope de corridas por hora**: cada pregunta al chat corre como una «corrida» del asistente; por empresa hay un límite por hora (default 20, configurable). Al llegar al tope, el chat responde 429 con un mensaje claro y podés reintentar más tarde.

## Cuándo usarlo

- Querés una vista de «qué necesita mi atención hoy» sin recorrer módulo por módulo.
- Preferís preguntarle al panel («¿qué publicaciones salieron hoy?», «¿tengo comentarios sin responder?») en vez de navegar pantallas.
- Querés que el equipo arranque el día con un resumen automático en la portada.

## Cómo abrirlo

Andá a **Configurar → Asistentes guiados → Home agéntico** (`/admin/wizard/home-agentico`). El asistente tiene 5 pasos: qué es y activación (con tutorial embebido), conectar cuentas, probar el chat, brief matinal y cierre. También podés activarlo durante el **Configuración general** (first-run): hay un paso opt-in «Home agéntico (opcional)» antes de usuarios.

Al finalizar, `applyWizardSave` persiste:

- `feature_overrides.home_agentico = true` (fila global): prende el módulo.
- `app_settings.home_brief_enabled = 'true'|'false'`: prende o no el brief (default OFF).
- `app_settings.home_brief_hour` (0-23): hora local de generación (default 8).

Para apagarlo, volvé al wizard y desactivá el flag (o poné `feature_overrides.home_agentico = false`): la portada vuelve al CTA de activación y el chat responde 404, sin tocar nada de lo configurado.

## Qué puede hacer el asistente (y qué no)

El chat no navega libre por el panel: ejecuta un **catálogo cerrado de herramientas**, una por módulo activo. Si el módulo está apagado, la herramienta ni existe para tu empresa (el asistente lo dice y listo).

| Herramienta | Qué devuelve | Requiere |
| --- | --- | --- |
| `resumen_hoy` | KPIs, alertas y próximas publicaciones del dashboard | siempre (core) |
| `estado_cuentas_redes` | health check de las cuentas conectadas | siempre (core) |
| `proximas_publicaciones` | las próximas N salidas del calendario | siempre (core) |
| `inbox_pendientes` | conteo y últimos ítems sin responder | módulo `social_inbox` ON |
| `leads_nuevos` | últimos leads del CRM | módulo `crm_generic_mcp` ON |
| `crear_borrador` | **propuesta** de borrador (write) | siempre — propone, nunca aplica |

Lo que **no** puede hacer, por diseño:

- **No toca servicios, credenciales ni toggles de configuración.** El catálogo es una allowlist: no existe forma de que el asistente llegue a servicios de otros módulos ni a cambiar settings (deny core verificado con tests de aislamiento).
- **No publica, no envía, no escribe nada solo.** La única escritura (`crear_borrador`) frena siempre en la **bandeja de aprobaciones** (`/admin/agentic/approvals`): el borrador real se crea recién cuando una persona aprueba. La herramienta misma no escribe en ninguna tabla, ni siquiera con aprobación automática.
- **No ve claves.** Todo resultado pasa por un sanitizador que elimina campos que puedan portar credenciales (`token`, `secret`, `password`, `api_key`, `credential`) en cualquier nivel de anidación, antes de mostrarte nada.

## Límites y presupuestos

- **Herramientas por corrida**: máximo 8 llamadas a herramientas por pregunta (default; setting `home_agentic_max_tools_per_run`). Si el plan necesita más, la corrida frena con mensaje honesto en vez de escaparse.
- **Corridas por hora**: máximo 20 corridas del home por empresa por hora (default; setting `home_agentic_max_runs_per_hour`). El conteo usa una ventana móvil de 1 h sobre las corridas reales del tenant; al llenarse, la ruta responde **429 real** antes de abrir el stream.
- **Sin LLM configurado**: el chat depende del router de LLM del panel (misma configuración que el resto, incluido BYOK si lo activaste). Sin proveedor disponible, la corrida falla con error claro; ningún dato se pierde.

## Seguridad, en criollo

- **Opt-in total**: viene apagado; activarlo es una decisión explícita desde el wizard. Apagado, el chat responde 404 y la portada solo muestra la invitación a activarlo.
- **Una empresa no ve a otra**: las herramientas leen solo los datos del tenant de la sesión (aislamiento por empresa verificado con un gauntlet cross-tenant dedicado).
- **Lo que el asistente responde ya pasó por el filtro de credenciales**: aunque una API devuelva un token en un campo raro, no llega a tu pantalla.
- **Todo lo que propone queda registrado**: las propuestas de escritura (`crear_borrador`) se aprueban o rechazan una por una en la bandeja de aprobaciones, con trazabilidad del runtime agentico.

## Preguntas frecuentes

- **¿El brief gasta LLM?** No. El brief es 100 % determinístico: recalcula las mismas cifras de las herramientas de lectura. Si una cifra sorprende, el botón «Regenerar brief» de la portada la recalcula al instante.
- **¿El chat gasta LLM?** Sí: cada pregunta planifica y redacta con tu configuración de LLM (Ollama, OpenRouter, OpenAI, BYOK…). Los límites de herramientas/corridas existen justamente para que un uso intensivo no dispare el costo.
- **El chat dice «no conozco esa herramienta».** La herramienta que pidió no está en el catálogo de tu empresa (módulo apagado) o el nombre no existe en el catálogo cerrado. Activá el módulo correspondiente o reformulá la pregunta con los datos de la tabla de arriba.
- **El chat responde 404.** El módulo está apagado (fail-closed). Activá el home agéntico desde el wizard.
- **El chat responde 429.** Llegaste al tope de corridas de la última hora (20 por defecto). Esperá a que corra la ventana o subí el setting `home_agentic_max_runs_per_hour` desde Configuración.
- **Hice una propuesta y no pasó nada.** Es lo correcto: la propuesta está esperando en la **bandeja de aprobaciones** (`/admin/agentic/approvals`). Ahí la aprobás o la rechazás; recién al aprobar se crea el borrador.
- **El brief no aparece.** El brief automático viene apagado por defecto (`home_brief_enabled` OFF): usá «Generar brief» en la portada para uno a mano, o activá el brief diario desde Configuración (elegí también la hora).

## Guía relacionada

- [Módulos y funciones on/off](/admin/docs/guides/MODULOS.md) — el flag `home_agentico` vive en el registro de módulos default-OFF.
- [Agentes de IA](/admin/docs/guides/AI_AGENTS.md) — el runtime agentico que ejecuta las corridas del chat y la bandeja de aprobaciones.
