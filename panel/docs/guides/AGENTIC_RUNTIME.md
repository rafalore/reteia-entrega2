---
title: Modo agentes autónomos
description: El modo agentes autónomos deja que la IA ejecute cadenas de pasos sola (investigar, redactar, decidir) con un tope de presupuesto. Si algo falla o se acaba el presupuesto, la tarea se pausa y te avisa en la campana del panel. Nunca publica nada a medias.
audience: user
tags: [guides, ai, agents, agentes, ia, autonomo, runtime]
last_verified: 2026-11-12
status: draft
---
> [!WARNING]
> Las publicaciones reales siempre requieren tu aprobación. Una tarea de agentes puede preparar, investigar y redactar sola, pero nunca publica contenido terminado sin que una persona lo apruebe. Y si algo sale mal, la tarea **se pausa y te avisa**: no aborta en silencio ni deja trabajos a medias.

# 🤖 Modo agentes autónomos

El **modo agentes autónomos** (módulo `agentic_runtime`) lleva la IA un paso más allá del creador de contenido: en vez de responder una pregunta por vez, ejecuta **cadenas de pasos** sola — investigar un tema, redactar borradores, tomar decisiones entre opciones — guardando el resultado de cada paso para que el siguiente lo use.

> [!TIP]
> ¿Buscás el módulo clásico de tareas de IA (`/admin/agents`)? Ese sigue igual y no cambia: es el lugar para tareas puntuales de investigación o generación. El modo autónomo es para procesos de varios pasos que se ejecutan de corrido. Ver [Agentes IA](/admin/docs/guides/AI_AGENTS.md).

## ¿Por qué es útil?

- Te ahorra el "ir y venir": una sola instrucción de alto nivel se descompone en pasos que la IA ejecuta sola.
- Es seguro por diseño: tiene **tope de presupuesto** y **perfiles de autonomía**, y cualquier problema pausa la tarea en vez de improvisar.

## Requisitos previos

- El módulo **Modo agentes autónomos** (`agentic_runtime`) activado (ver [Módulos y funciones on/off](/admin/docs/guides/MODULOS.md)).
- Al menos un LLM configurado (ver [Configurar LLM](/admin/docs/guides/LLM_SETUP.md)).
- Viene **apagado de fábrica**: ningún preset (Esencial, Estándar, Avanzado ni Total) lo activa. Tenés que prenderlo a mano, a propósito.

## Cómo activarlo

1. Andá a **Configurar → Módulos**.
2. En el grupo **Inteligencia artificial**, buscá **Modo agentes autónomos**.
3. Activá el toggle. Al ser un módulo de default apagado, el toggle guarda tu decisión explícita: apagarlo y prenderlo de nuevo no depende del preset que uses.

## Perfiles de autonomía

Elegís cuán "osada" es la IA en cada tarea:

| Perfil | Cómo se comporta |
|---|---|
| **Conservador** | Frena a la primera señal de problema y te pide revisión. Ideal para empezar. |
| **Equilibrado** | Reintenta con otro enfoque una vez antes de frenar. El punto medio recomendado. |
| **Máxima** | Insiste más veces antes de escalar a un humano. Usalo solo si ya confiás en el flujo. |

> [!IMPORTANT]
> En todos los perfiles pasa lo mismo si la IA no logra completar un paso: **la tarea se pausa y te avisa**. Nunca sigue "haciendo algo" para salvar la situación sin consultarte.

## Goals autónomos: objetivos de varios pasos

Un **goal** es la forma más simple de usar el modo autónomo: contás el objetivo en criollo ("generar 4 posts por semana durante un mes para el lanzamiento") y el sistema se encarga de todo el proceso.

1. Andá a **Goals autónomos** (`/admin/agentic`) y tocá **Crear goal**.
2. Completá el wizard: canales, cantidad, fechas y tono.
3. El **supervisor** te hace preguntas si le falta contexto (máximo 3 rondas): canales, fechas, matices de la marca.
4. El **planner** convierte tu objetivo en un **plan de pasos** (JSON) que ves completo y podés editar a mano antes de que se ejecute nada. Si no te convence, lo regenerás con IA.
5. Cuando el plan te cierra, tocás **Ejecutar goal**.

Cosas importantes del flujo:

- **Vos mandás sobre el plan.** El plan es un JSON validado: si algo queda roto, te lo marcamos y no se ejecuta nada. Podés editar cualquier paso antes y después de ejecutar.
- **La publicación siempre frena en humano.** Todo plan que publica contenido termina en un paso `publish` que se detiene a esperar tu aprobación. La IA prepara, nunca publica sola.
- **Hay cola de ejecución.** Por defecto corren hasta 2 goals a la vez por cuenta; si se acupa el cupo, el tuyo queda **encolado** y arranca solo en cuanto se libera, en orden de llegada.
- **Si algo falla o se pausa, no se pierde nada.** Cada paso completado queda guardado; al reanudar, la tarea sigue desde donde quedó (igual que el resto del modo autónomo).

## Tu primera publicación aprobada, de cero

Recorrido completo del flujo feliz: del objetivo en criollo al contenido publicado (con tu firma en el medio).

1. **Creá el goal.** Andá a **Goals autónomos** (`/admin/agentic`) y tocá **Crear goal**. Completá el wizard: qué querés lograr, canales, cantidad y tono.
2. **Respondé al supervisor si te pregunta.** Aparece en la ficha del goal (`/admin/agentic/goals/<id>`), en el panel *Diálogo con el supervisor*. Con tu respuesta, el contexto le alcanza para planificar.
3. **Revisá el plan y editá lo que quieras.** En la misma ficha ves el plan como JSON: cada paso (`generate_text`, `report`, `critic`, `publish`), qué depende de qué y con qué inputs. Todo editable, y todo validado: si dejás algo roto, te lo marcamos y no se ejecuta nada. Si no te convence el plan, **Regenerar plan con IA**.
4. **Ejecutá el goal.** El botón **Ejecutar goal** dispara la corrida contra el runtime. Los pasos de generación y reporte corren solos (los independientes, en paralelo); un paso `critic` con checklist puede reescribir el borrador una vez antes de darlo por bueno.
5. **El publish frena a esperarte.** Cuando la corrida llega al paso `publish`, la tarea **se pausa** y el paso aparece en la **bandeja de aprobaciones** (**Agentes → Aprobaciones**), con un aviso en la campana del panel. Nada se publicó todavía: el paso queda esperando tu decisión.
6. **Aprobá con el resultado final.** En la bandeja revisás el contenido del paso y tocás **Aprobar**: la corrida retoma, cierra el goal y tu decisión queda guardada en la memoria del sistema para que los próximos borradores respeten tu criterio. Si no te convence, rechazás con motivo o corregís el contenido a mano antes de reanudar (ver [La bandeja de aprobaciones](#la-bandeja-de-aprobaciones)).

> [!TIP]
> Mientras tanto podés probar todo el pipeline sin el freno final: un plan cuyo último paso sea `report` (y no `publish`) corre de punta a punta y cierra el goal solo. Así validás generación, paralelismo y critic sin depender de la aprobación manual.

> [!TIP]
> Los pasos del plan pueden transferirse el control entre sí (un paso decide si el siguiente corresponde a Community o a Legal, por ejemplo) y pueden pedir revisión con checklist antes de dar un borrador por bueno. Todo eso se configura en el plan mismo.

## La bandeja de aprobaciones

**Agentes → Aprobaciones** (`/admin/agentic/approvals`) es tu bandeja de entrada para todo lo que el modo autónomo frenó a esperarte. Cuando una corrida llega a un paso que requiere tu decisión — un `publish`, un `approval_gate`, o cualquier paso configurado para frenar — el paso aparece acá con su contenido y un contador en el menú (al lado de **Aprobaciones**) te avisa cuántas decisiones tenés pendientes.

- **Una card por corrida.** Ves el goal, el paso que frenó, el contenido que la IA preparó y cuánto hace que espera. Las corridas que más esperan aparecen primero.
- **Aprobar.** Revisá el contenido y tocá **Aprobar** (opcionalmente con un motivo). Tu decisión queda registrada con tu nombre y la corrida queda lista para reanudar.
- **Rechazar con motivo.** El paso queda marcado como rechazado con tu motivo, visible en la card. Rechazar no descarta nada: te deja corregir y seguir.
- **Corregir a mano.** En **Corregir a mano** editás el contenido del paso (JSON si aplica, o texto libre) y guardás. Al reanudar, la tarea toma **tu versión**, no la de la IA, y continúa desde ahí sin repetir el paso.
- **Reanudar.** Cuando una corrida no tiene más pasos frenados, su card muestra el botón **Reanudar corrida**: la tarea retoma en segundo plano con tus decisiones aplicadas. Si vuelve a frenar, vuelve a aparecer en la bandeja.
- **La IA aprende de tus decisiones.** Cada aprobación, rechazo y corrección queda guardada: si rechazaste algo por "demasiado largo", el próximo borrador tiende a ser más conciso.
- **Cambios de funciones.** Los agentes también pueden proponer activar o desactivar funciones del panel; las protegidas (como este modo o los triggers) frenan acá y solo se aplican si las aprobás. El núcleo es intocable. Ver [Servicios mínimos y activación progresiva](/admin/docs/guides/SERVICIOS_MINIMOS.md).
- **Funciones globales y cuentas cliente.** Si la corrida corre para una empresa que **no es el dueño de la plataforma**, cualquier propuesta de prender o apagar funciones —incluso las que en tu propia cuenta serían estándar— se convierte en propuesta que frena en la bandeja del dueño. Ningún agente de una cuenta cliente puede cambiar módulos para todos por su cuenta.

> [!IMPORTANT]
> La bandeja es **por cuenta**: cada tenant ve solo las corridas de su cuenta, y nadie puede aprobar ni editar la corrida de otro tenant (el runtime también lo verifica por dentro: si una corrida ajena se intenta reanudar o editar declarando otro tenant, se rechaza). Las decisiones se auditan (quién, qué paso y por qué).

## Triggers: qué despierta a los goals

Un **trigger** es lo que despierta a un goal sin que vos tengas que tocar nada: llega un webhook, se cumple un horario, entra un mensaje al inbox o hay ítems nuevos en un feed RSS. El goal se ejecuta con los frenos de siempre (presupuesto, perfiles y aprobación humana para publicar).

1. Andá a **Goals autónomos** (`/admin/agentic`), abrí el goal y tocá **Crear trigger**.
2. Elegí el tipo:
   - **Webhook entrante:** el sistema te da una URL con token (`POST /webhooks/agentic/<token>`); cualquier sistema externo puede llamarla para despertar el goal.
   - **Agenda (cron):** definí el horario con una expresión cron de 5 campos (ej. `0 9 * * 1` = todos los lunes a las 9).
   - **Inbox:** se dispara cuando entra un mensaje al inbox; podés pedir que el texto contenga una palabra clave.
   - **RSS:** revisa periódicamente una URL de feed y despierta el goal cuando hay ítems nuevos.
3. Elegí el **nivel de autonomía**, opcionalmente cargá una **deny-list** y guardá.

Cosas importantes:

- **Nivel de autonomía por trigger:** en **Nivel 0** el evento queda colgado y lo confirmás a mano desde la ficha antes de que arranque nada; en **Nivel 1** (default) el goal arranca solo pero respeta los gates habituales; en **Nivel 2** (opt-in explícito) auto-aprueba solo los pasos internos — `publish` y `approval_gate` **siempre** frenan en humano, en cualquier nivel.
- **Deny-list de acciones:** podés prohibir acciones concretas (por tipo de acción del plan) aunque el nivel de autonomía permita otra cosa. La deny-list gana siempre.
- **Historial de eventos:** cada disparo queda registrado en la ficha del trigger: qué llegó, qué decidió el motor (ejecutó, quedó esperando tu confirmación, lo denegó, se frenó por presupuesto) y qué corrida generó. Sirve para auditar qué pasó y por qué.
- **Cada tipo es un módulo aparte:** webhook, agenda, inbox y RSS se prenden individualmente en **Configurar → Módulos** (`agentic_trigger_webhook`, `agentic_trigger_schedule`, `agentic_trigger_inbox`, `agentic_trigger_rss`), además del módulo general `agentic_runtime`.

> [!TIP]
> Para probar, empezá por un trigger de **Nivel 0**: ves llegar el evento en la ficha, revisás el payload y lo confirmás a mano. Cuando el flujo te cierra, subí a Nivel 1.

## Presupuesto: cuánto puede gastar una tarea

Cada tarea de agentes tiene límites de consumo de IA (cantidad de llamadas, pasos y tokens). Además, tu instancia puede tener un **presupuesto diario** global.

Cuando se agota cualquiera de los dos:

1. La tarea **se pausa** en ese momento (no se pierde lo ya hecho).
2. Recibís una **notificación en la campana** del panel: qué pasó y cómo reanudar.
3. Al reanudar, la tarea **sigue desde donde quedó**, sin repetir pasos ya completados.

Dos topes más protegen la cuenta:

- **Cupo diario de llamadas a la IA.** Cada paso que usa IA consume del cupo diario del plan de tu cuenta. Si el cupo no está resuelto o ya se agotó, la corrida **se pausa antes de llamar al modelo** (con aviso "cupo del plan agotado") en vez de gastar a ciegas: nada se consume cuando no hay cupo. Al activar el modo agentes se cargan topes de bolsillo por defecto para la cuenta (1.000.000 de tokens y USD 5), que el dueño de la plataforma puede ajustar.
- **Límite de corridas por hora.** Una cuenta puede crear hasta **20 corridas por hora** (ventana móvil, configurable por la plataforma con `AGENTIC_MAX_RUNS_PER_HOUR`). Al llegar al tope, el disparo se rechaza con aviso y los goals encolados esperan a que la ventana se mueva: protege contra bucles o reintentos desbocados, y cada cuenta tiene su propia ventana.

## Las notificaciones

La campana del panel te avisa con **un solo aviso por tarea y por motivo**:

- **Presupuesto agotado**: se acabó el tope de la tarea o del mes.
- **Se va a reintentar con otro enfoque**: un paso falló y la IA lo replanifica.
- **Necesita tu revisión**: la IA prefirió frenar en vez de arriesgar un mal resultado.

Cada aviso te dice qué pasó y cómo reanudar, y linkea a esta guía.

## Preguntas frecuentes

**¿Publica contenido sin que yo lo vea?**
No. La publicación real siempre pasa por tu aprobación, igual que el resto del panel. El modo autónomo prepara y ejecuta pasos; el control final sigue siendo tuyo.

**Se pausó una tarea: ¿perdí lo que hizo?**
No. Cada paso completado queda guardado. Al reanudar, la tarea retoma exactamente donde estaba.

**¿Por qué no veo el toggle en Módulos?**
El módulo siempre aparece en **Configurar → Módulos**, en el grupo **Inteligencia artificial**. Viene apagado de fábrica y ningún preset lo prende: activarlo es una decisión explícita tuya. Si no lo ves, revisá que tu rol tenga permiso para administrar módulos.

**Appliqué el preset Total y el modo agentes sigue apagado.**
Es a propósito: es uno de los módulos que vienen apagados de fábrica (default-OFF, como el home agéntico o el Content Studio) y ningún preset los prende. Activarlo es una decisión explícita, justamente porque consume más recursos de IA que el resto.

## Aprobación paso a paso y control de calidad

Además de los perfiles y el presupuesto, el modo autónomo puede pedirte intervención **en momentos puntuales** de una tarea, sin que tengas que mirar todo de corrido:

- **Aprobación antes de seguir:** algunos pasos sensibles pueden configurarse para frenar apenas la IA los termina, aunque no hayan fallado. Vos revisás el resultado, y decidís: **aprobar** (la tarea sigue) o **rechazar** con un motivo. También podés pedirle a la IA que frene solo si detecta algo raro en el resultado.
- **Escalación por fallas repetidas:** si un paso falla una y otra vez, la tarea puede escalarse directo a vos en vez de seguir reintentando a ciegas.
- **Corregir a mano y seguir:** si un paso salió mal o no te convence, podés **editar el resultado a mano** y reanudar: la tarea toma tu versión corregida y continúa desde ahí, sin repetir el paso.
- **Revisor de calidad (checklist):** un paso puede tener una lista de requisitos que un evaluador verifica antes de darlo por bueno. Si no cumple, la IA lo reescribe una vez; si tras dos revisiones sigue sin cumplir, la tarea frena y te avisa.
- **La IA aprende de tus decisiones:** cada aprobación, rechazo o corrección tuya queda registrada, y las decisiones más recientes se le muestran a la IA como referencia al escribir los próximos pasos: si rechazaste algo por "demasiado largo", el siguiente borrador tiende a ser más conciso.

> [!INFO]
> Las decisiones en sí (aprobar, rechazar, corregir, reanudar) se hacen desde la [bandeja de aprobaciones](#la-bandeja-de-aprobaciones). Lo que hoy **no** tiene pantalla propia es la **configuración por flujo**: qué pasos frenan (siempre / solo ante una señal de alerta), cuántas fallas disparan la escalación y qué checklist usa el revisor. Eso se define en el plan JSON del goal, y solo aplica con el módulo `agentic_runtime` activo.
