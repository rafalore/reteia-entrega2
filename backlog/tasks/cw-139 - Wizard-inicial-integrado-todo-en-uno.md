# CW-139 — Wizard inicial integrado (todo-en-uno) para setup de tenant

**Estado:** pendiente (backlog)
**Pedido por:** Rafael (sesión 2026-10-20, mientras probaba Reteia en vivo)

## Contexto

Hoy el panel tiene ~36 wizards individuales (`/admin/wizards`) que el usuario debe
recorrer a mano en orden desconocido: general, brand, modules, prompts, llm, email,
mcp, linkedin, etc. Para un tenant nuevo (o recién limpio, como el de Comway) no
existe un asistente único que encadene todo el setup inicial.

El wizard `onboarding` existente ("Alta de cliente nuevo") es para dar de alta
**otros** tenants nuevos en el sistema (Reteia + Odoo + SgChat), no para configurar
el propio. No cubre el pedido.

## Qué se pide

Un **wizard inicial maestro** (ej. `/admin/wizard/start` o `/admin/start`) que:

1. Guíe paso a paso el setup completo de un tenant en una sola corrida:
   1. Configuración general (empresa, URL, zona horaria, notificaciones)
   2. Marca (logo, colores, tono)
   3. Módulos a activar
   4. Prompts maestros / master prompt de la empresa
   5. LLM (config + test de conexión, Ollama/OpenRouter)
   6. MCP / SgChat (habilitar servidor)
   7. Email (opcional)
   8. Redes sociales (opcional, LinkedIn primero)
2. Reutilice los pasos ya definidos en `src/wizards/*.ts` (no duplicar lógica de
   guardado: cada wizard ya tiene su `save`/POST; el maestro debe orquestar los
   mismos steps).
3. Muestre progreso global (ej. "paso 3 de 8") y permita cortar/retomar (los
   wizards ya persisten avance por usuario — reusar ese mecanismo).
4. Al finalizar, marcar el tenant como "setup completo" y ofrecer ir al Centro de
   activación (`/admin/activation`) para las secciones opt-in.
5. Entrar al panel con tenant sin setup completo debería redirigir/rediseñar la
   home hacia este wizard (banner o redirect suave, no forzado).

## Toggles de habilitación (qué se prende y qué no)

Cada paso del wizard maestro lleva un toggle **"Habilitar"** visible arriba del
paso. Si está apagado, el paso se marca como saltado y no se guarda nada ni se
exige completarlo (no bloquea el "Siguiente"). Estados por defecto propuestos:

| Paso | Toggle | Default | Notas |
|------|--------|---------|-------|
| Configuración general | — (siempre activo) | ON fijo | Sin toggle: es obligatorio (empresa, URL, zona horaria) |
| Marca | — (siempre activo) | ON fijo | Obligatorio mínimo: nombre + logo; colores/tono opcionales dentro del paso |
| Módulos a activar | uno por módulo | Ver lista abajo | Cada módulo es un toggle independiente |
| Master prompt empresa | — (siempre activo) | ON fijo | Se genera con LLM a partir de la web de la empresa; editable |
| LLM | — (siempre activo) | ON fijo | Obligatorio para generación de contenido; Ollama primero, OpenRouter fallback |
| MCP / SgChat | Habilitar MCP | ON | Si se apaga, SgChat queda desconectado del panel |
| Email (EnvialoSimple) | Habilitar email | OFF | Opt-in: pedir credenciales al activar; si está OFF el paso se salta |
| LinkedIn | Habilitar LinkedIn | OFF | Opt-in: queda para cuando terminemos la app de LinkedIn Developer |
| Instagram | — | FUERA DE SCOPE | No incluir por ahora (Rafael, 2026-10-20) |

**Defaults de los toggles por módulo (paso "Módulos"):**

- ON por defecto: Blog, Generación de contenido (AI), Imágenes, RSS.
- OFF por defecto: Meta Ads (requiere cuenta publicitaria), Email masivo
  (duplica con el toggle de Email; si se prende uno, apagar/sincronizar el otro),
  LinkedIn (hasta tener la app aprobada).
- Regla: un módulo apagado no debe aparecer en el menú del panel ni consumir
  recursos (jobs, LLM calls) aunque tenga datos guardados.

## Notas

- Los wizards individuales deben seguir existiendo para reconfigurar áreas sueltas.
- Cuidado con el alcance: solo orquestación + UI de progreso; la lógica de guardado
  ya vive en cada wizard.
- Ver `src/wizards/index.ts` (`allWizards`) y `src/wizards/onboarding.ts` como
  referencia de estructura de steps.
