---
title: Adapters LoRA por espacio de trabajo
description: El ajuste fino por espacio de trabajo aprende de tus aprobaciones y rechazos de borradores. Exportás el dataset, entrenás un adapter QLoRA en Google Colab (o una GPU local), lo servís con Ollama y lo registrás en el panel — a partir de ahí, las llamadas locales de ese espacio usan tu modelo afinado solo, sin tocar nada más.
audience: user
tags: [guides, ai, lora, adapter, finetuning, ollama, qlora]
last_verified: 2026-11-12
status: draft
---
> [!NOTE]
> Módulo opt-in: viene apagado por defecto. Se activa desde **Configurar → Módulos** (`lora_adapters`). Con el módulo apagado, la página de adapters muestra un aviso y las llamadas LLM no cambian en nada. La página **Adapters LoRA** no tiene entrada propia en el menú: se abre directo por URL en **`/admin/settings/llm-adapters`**.

# 🧩 Adapters LoRA por espacio de trabajo

El panel **no entrena en el servidor**. Lo que hace es aprovechar una fuente de verdad que ya existe — tus decisiones de aprobación y rechazo de borradores — para entrenar un **adapter LoRA** (QLoRA + DPO) en una GPU externa y servirlo con Ollama. Cuando el adapter está registrado y el módulo activado, **las llamadas a proveedores locales de ese espacio de trabajo usan el modelo afinado automáticamente**; si algo no resuelve, se usa el modelo base y listo (fail-open: nunca se tira una llamada por esto).

## ¿Qué aprende el adapter?

De cada borrador que **aprobás o rechazás** en la cola de revisión, el panel arma pares de preferencia `{prompt, chosen, rejected}`:

- `prompt`: el brief de la pieza (tema, tipo, red, categoría, país, tono, palabras clave, público).
- `chosen`: el contenido que aceptaste.
- `rejected`: el contenido que rechazaste, del mismo contexto de brief.

El entrenamiento DPO ajusta el modelo base para **preferir lo que vos aprobás** sobre lo que rechazás, dado el mismo brief. Los pares se arman dentro del mismo contexto (mismo tipo de pieza + categoría + red + país) y en orden cronológico: el primer aprobado se empareja con el primer rechazado de ese grupo.

## Flujo completo

### 1. Exportar el dataset

**`/admin/settings/llm-adapters`** muestra, por espacio de trabajo, cuántos borradores aprobados/rechazados hay y cuántos pares DPO salen de ellos. Con al menos **20 pares**, el botón **Exportar dataset** descarga un JSONL con una preferencia por línea.

### 2. Entrenar en Google Colab (o GPU local)

En la misma página, el bloque **Script de entrenamiento** (dentro del `<details>`) genera el script Python completo: Unsloth carga el modelo base en 4-bit, TRL entrena con DPO y exporta el adapter a GGUF (`adapter.gguf`, cuantización q4_k_m). Subí el JSONL al entorno, pegá el script y dejalo correr (runtime GPU T4 alcanza para empezar; A100 es más rápido).

### 3. Servir el adapter con Ollama (convención de nombres)

Copiá el `.gguf` al servidor (por ejemplo `/var/lib/reteia/adapters/`) y creá un modelo de Ollama con el nombre que el panel va a pedir. **El panel pide el modelo como `<modelo base>:<nombre del adapter>`**, así que el `ollama create` tiene que usar exactamente ese tag:

```dockerfile
# Modelfile
FROM qwen3:4b
ADAPTER /var/lib/reteia/adapters/reteia-mi-espacio.gguf
```

```bash
ollama create "qwen3:4b:reteia-mi-espacio.gguf" -f Modelfile
ollama list   # tiene que aparecer qwen3:4b:reteia-mi-espacio.gguf
```

En Colab la línea equivalente (con `!`) está comentada al final del script de entrenamiento.

### 4. Registrar el adapter

De vuelta en **`/admin/settings/llm-adapters`**, completá el formulario **Registrar adapter**:

- **Espacio de trabajo**: el tenant dueño de las aprobaciones.
- **Nombre**: el nombre del `.gguf` (tiene que ser exactamente el `<nombre del adapter>` del tag de Ollama).
- **Path del archivo en el servidor**: dónde quedó el `.gguf`.
- **Modelo base**: el tag con el que se entrenó (default `qwen3:4b`).
- **Validar archivo** (opcional): chequea que el `.gguf` exista y pese entre 10 MB y 2 GB.

El registro se guarda en `app_settings` bajo la clave `lora_adapter:<tenantId>` (JSON `{name, path, model, created_at}`) — sin migraciones de base de datos.

### 5. Se usa solo

Con el módulo activado y el adapter registrado:

1. El panel resuelve el tenant de la llamada desde el contexto de la request (o de la corrida del runtime agentico).
2. Si el proveedor de la llamada es **local** (Ollama), hay adapter registrado para ese tenant y el flag `lora_adapters` está ON, la request pide `qwen3:4b:reteia-mi-espacio.gguf` en vez del modelo base.
3. En cualquier otro caso (flag OFF, proveedor en la nube, tenant sin adapter, registro corrupto), la llamada va al **modelo base**, sin errores.

En la tabla de la página, el adapter que efectivamente se está usando muestra el badge **En uso**.

## Qué NO cambia

- **Proveedores en la nube** (OpenRouter, OpenAI, etc.): jamás reciben el modelo del adapter.
- **El "Probar conexión" de Configurar → Inteligencia artificial → Proveedores de IA**: sigue probando el modelo base configurado.
- **Ollama directo** (`generateWithOllama` fuera del router con config): queda fuera de la resolución; la reescritura vive en el dispatch de `generateWithConfig` (`src/llm.ts`).
- **Costos y telemetría**: el adapter es un modelo local, con costo estimado $0 igual que el base; el span de observabilidad registra el modelo real de la respuesta.

## Troubleshooting

| Síntoma | Causa probable | Solución |
| --- | --- | --- |
| La tabla muestra el adapter pero sin badge **En uso** | El módulo está apagado, o el registro no resuelve (campos vacíos/corruptos) | Activá `lora_adapters` en Configurar → Módulos; re-registrá el adapter |
| Las llamadas van al modelo base pese al badge | El nombre del modelo pedido no existe en Ollama | Creá el modelo con `ollama create "<modelo base>:<nombre>" -f Modelfile` y verificá con `ollama list` |
| `file does not exist` / 404 de Ollama en las llamadas | El `.gguf` no está en el path registrado, o el nombre registrado no coincide con el tag creado | Corregí el path/nombre en el registro (o re-registrá); el panel falla abierto al modelo base, no tumba la llamada |
| "sin pares" en la tabla | Todavía no hay decisiones humanas suficientes | Aprobá/rechazá borradores en la cola de revisión; se necesitan ≥ 20 pares para exportar |
| Exportar dataset no aparece | Menos de 20 pares DPO | Seguí acumulando aprobaciones/rechazos del mismo espacio de trabajo |
| Quiero dejar de usar el adapter | — | Desactivá el módulo (afecta a todos los tenants) o borrá el registro (`DELETE FROM app_settings WHERE key = 'lora_adapter:<tenantId>'`) |
| El contenido afinado "degradó" respecto al base | `beta` bajo de DPO o pocos pares | Subí `beta` (0.3–0.5) en el script y reentrená con más pares; si sigue, serví el modelo base y no uses el adapter |

## Detalles técnicos

- **Resolución**: `resolveAdapterModelForTenant(tenantId)` en `src/lora-pipeline.ts` lee y valida `lora_adapter:<tenantId>`; la integración vive en `generateWithConfigDispatch` (`src/llm.ts`), único punto donde se reescribe el modelo.
- **Tenant en contexto**: se lee del ALS de `src/tenant.ts` (el mismo que usan BYOK y las métricas); las corridas del runtime agentico (`src/agents/goal-runner.ts`) envuelven su ejecución con ese scope, así el LLM del goal también ve el adapter.
- **Convención de tag**: `adapterOllamaName()` = `` `${model}:${name}` ``. El `name` registrado debe ser igual al tag usado en `ollama create`.
- **Tests**: `src/lora-pipeline.test.ts` cubre la resolución y los caminos fail-open con fetch mockeado.
