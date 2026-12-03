---
id: CW-170
title: 'Regla UI/UX: nunca campo libre para opciones que provienen de un sistema externo — siempre selector con opciones reales'
status: Backlog
assignee: []
created_date: '2026-10-20 15:58'
labels: [ux, validacion, regla-general]
milestone: m-0
dependencies: []
ordinal: 17000
---

# Contexto

Pedido de Rafael (2026-10-20). Caso concreto: en el wizard/config de LLM el
campo "Modelo" es texto libre y hay que tipear `comway-default` a mano. Si se
escribe mal, falla en runtime y el usuario no tiene forma de saber qué
opciones existen. Esto aplica a TODO el panel, no solo a LLM.

# Regla (aplica a todo desarrollo futuro y retroactivo)

**Nunca** un input de texto libre cuando las opciones válidas viven en otro
sistema o son un conjunto cerrado conocido. Siempre:

1. **Selector (dropdown/checkbox/radio) con las opciones reales obtenidas del
   sistema origen**, no hardcodeadas ni tipeadas:
   - Modelos Ollama → `GET {endpoint}/api/tags` (server-side, con timeout y
     cache corto; si no responde, mostrar error y opción "reintentar", no
     dejar tipear).
   - Modelos OpenRouter → `GET https://openrouter.ai/api/v1/models` (con la
     API key del tenant).
   - Otros casos: providers LLM, formatos de exportación, redes sociales
     conectadas, cuentas LinkedIn del ABM, tenant destino, idiomas, zonas
     horarias, etc.
2. **Validación server-side contra el conjunto permitido** aunque venga de un
   selector (defensa en profundidad).
3. **Mensaje de error que liste las opciones válidas** cuando la validación
   falle por dato legacy/manual.
4. Si el sistema origen está caído: bloquear el paso con mensaje claro en
   vez de permitir tipeo libre.

# Alcance inicial (casos conocidos a corregir)

- Wizard LLM + `/admin/settings/llm`: campo "Modelo" → selector poblado
  dinámicamente según el provider elegido (Ollama/OpenRouter/Gemini/etc.).
  Al cambiar de provider, refrescar la lista de modelos.
- Auditar todos los forms del panel (wizards, ABMs, settings) buscando
  inputs libres cuyo dominio sea cerrado/externo y convertirlos.

# Verificación

- Test: enviar modelo inválido por API → 400 con lista de válidos.
- Test: cambiar provider en el wizard → lista de modelos se refresca.
- Manual: cortar Ollama → wizard muestra error de conexión, no permite
  avanzar con tipeo libre.
