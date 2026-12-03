/**
 * lora-pipeline.ts - Pipeline de ajuste fino por tenant (SOTA fase 5, Clase 7).
 *
 * El panel NO entrena en el servidor: este modulo exporta los datos y genera
 * el script de entrenamiento para correr en una GPU externa (Google Colab o
 * GPU local), y registra el adapter GGUF resultante para servirlo con Ollama.
 *
 * Fuente real de pares (draft aceptado/rechazado con su brief/contexto):
 * la tabla `drafts` — la cola de revision humana clasica del panel. Aprobar
 * o rechazar un borrador escribe `status = 'approved' | 'rejected'`
 * (src/index.ts, acciones de revision) sobre una fila que ya trae el brief
 * completo (title, content_type, tone, keywords, target, category, country,
 * network) y el contenido. `approval_memory` NO es la fuente: es memoria
 * episodica de gates HITL del runtime agentico (few-shot para el executor)
 * cuyos artefactos viven en `blackboard_entries` por corrida/nodo, sin par
 * elegido/rechazado versionado.
 *
 * Armado de pares: se agrupan los drafts del tenant por contexto de brief
 * (content_type + category + network + country) y se empareja, en orden
 * cronologico, cada draft aprobado con uno rechazado del mismo grupo. Cada
 * par { prompt, chosen, rejected } alimenta DPO: el prompt es el brief, el
 * chosen es la pieza que el humano acepto y el rejected la que rechazo.
 *
 * Registro del adapter: clave `lora_adapter:<tenantId>` en `app_settings`
 * (JSON {name, path, model, created_at}) — sin migraciones.
 * Uso real (fase 6): `resolveAdapterModelForTenant(tenantId)` resuelve el
 * adapter registrado y `generateWithConfig` (src/llm.ts) pide a Ollama el
 * modelo `<model>:<name>` (convencion: `ollama create <model>:<name>` con un
 * Modelfile `FROM <model>` + `ADAPTER <path>`) cuando el provider es local,
 * el flag `lora_adapters` esta ON y hay tenant en contexto. Falla de
 * resolucion = modelo base (fail-open, nunca tumba la llamada).
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */

import { db, getAppSetting, setAppSetting } from './db';

/** Modelo base por defecto para el entrenamiento QLoRA. */
export const DEFAULT_BASE_MODEL = 'qwen3:4b';

/** Tamaño minimo razonable de un adapter GGUF (10 MB). */
export const ADAPTER_MIN_BYTES = 10 * 1024 * 1024;
/** Tamaño maximo razonable de un adapter GGUF (2 GB). */
export const ADAPTER_MAX_BYTES = 2 * 1024 * 1024 * 1024;

/** Minimo de pares por defecto para exportar un dataset utilizable. */
export const DEFAULT_MIN_PAIRS = 20;

/** Feature flag del modulo (DEFAULT_OFF; registro en src/features.ts). */
export const LORA_ADAPTERS_FEATURE = 'lora_adapters';

/**
 * @summary Un par de preferencia para entrenamiento DPO.
 */
export interface PreferencePair {
  /** Brief de la pieza (contexto del draft aceptado/rechazado). */
  prompt: string;
  /** Contenido del draft que el humano acepto. */
  chosen: string;
  /** Contenido del draft que el humano rechazo. */
  rejected: string;
}

/**
 * @summary Shape del registro de adapter guardado en app_settings.
 */
export interface LoraAdapterRecord {
  name: string;
  /** Path absoluto del archivo .gguf en el servidor. */
  path: string;
  /** Modelo base con el que se entreno. */
  model: string;
  created_at: string;
}

/** Shape minima de las columnas de drafts que usa el pipeline. */
interface DraftRow {
  id: number;
  tenant_id: string | null;
  title: string;
  content: string;
  content_type: string;
  tone: string | null;
  keywords: string | null;
  target: string | null;
  category: string | null;
  network: string | null;
  country: string | null;
  status: string;
  created_at: string;
}

/**
 * @summary Clave de app_settings donde se registra el adapter de un tenant.
 */
export function adapterSettingKey(tenantId: string): string {
  return `lora_adapter:${tenantId}`;
}

/**
 * @summary Brief en lenguaje natural a partir del contexto del draft.
 * @description Es el `prompt` del par de preferencia: resume titulo, tipo de
 * pieza, red, categoria, pais, tono, palabras clave y publico objetivo.
 */
function buildBriefPrompt(d: DraftRow): string {
  const lines = [
    'Escribí una pieza de contenido para redes sociales con las siguientes pautas:',
    `Tema / título: ${d.title}`,
    `Tipo de pieza: ${d.content_type === 'article' ? 'artículo' : 'post'}`,
  ];
  if (d.network) lines.push(`Red: ${d.network}`);
  if (d.category) lines.push(`Categoría: ${d.category}`);
  if (d.country && d.country !== 'both') lines.push(`País: ${d.country}`);
  if (d.tone) lines.push(`Tono: ${d.tone}`);
  if (d.keywords) lines.push(`Palabras clave: ${d.keywords}`);
  if (d.target) lines.push(`Público objetivo: ${d.target}`);
  return lines.join('\n');
}

/**
 * @summary Pares de entrenamiento de un tenant desde sus drafts aprobados/rechazados.
 * @description Agrupa por contexto de brief (content_type + category + network
 * + country) y empareja, en orden cronologico, aprobados con rechazados del
 * mismo grupo. Solo cuentan drafts con contenido no vacio.
 * @param tenantId - Tenant dueño de los drafts.
 * @returns Pares {prompt, chosen, rejected} en orden estable.
 */
export function trainingPairsForTenant(tenantId: string): PreferencePair[] {
  const rows = db
    .prepare(
      `SELECT id, tenant_id, title, content, content_type, tone, keywords, target,
              category, network, country, status, created_at
       FROM drafts
       WHERE tenant_id = ? AND status IN ('approved', 'rejected') AND content != ''
       ORDER BY created_at ASC, id ASC`,
    )
    .all(tenantId) as DraftRow[];

  // Agrupar por contexto de brief: solo aprobados/rechazados del MISMO
  // contexto forman un par real (mismo brief, dos desenlaces posibles).
  const approvedByCtx = new Map<string, DraftRow[]>();
  const rejectedByCtx = new Map<string, DraftRow[]>();
  for (const row of rows) {
    const key = [row.content_type, row.category ?? '', row.network ?? '', row.country ?? ''].join('|');
    const bucket = row.status === 'approved' ? approvedByCtx : rejectedByCtx;
    const list = bucket.get(key) ?? [];
    list.push(row);
    bucket.set(key, list);
  }

  const pairs: PreferencePair[] = [];
  for (const [key, approved] of approvedByCtx) {
    const rejected = rejectedByCtx.get(key) ?? [];
    const n = Math.min(approved.length, rejected.length);
    for (let i = 0; i < n; i++) {
      pairs.push({
        prompt: buildBriefPrompt(approved[i]),
        chosen: approved[i].content,
        rejected: rejected[i].content,
      });
    }
  }
  return pairs;
}

/**
 * @summary Cuenta los pares de entrenamiento disponibles de un tenant.
 */
export function countTrainingPairs(tenantId: string): number {
  return trainingPairsForTenant(tenantId).length;
}

/**
 * @summary Cuenta drafts aprobados y rechazados de un tenant (para la UI).
 */
export function countDraftDecisions(tenantId: string): { approved: number; rejected: number } {
  const row = db
    .prepare(
      `SELECT SUM(CASE WHEN status = 'approved' THEN 1 ELSE 0 END) AS approved,
              SUM(CASE WHEN status = 'rejected' THEN 1 ELSE 0 END) AS rejected
       FROM drafts
       WHERE tenant_id = ? AND status IN ('approved', 'rejected')`,
    )
    .get(tenantId) as { approved: number | null; rejected: number | null } | undefined;
  return { approved: row?.approved ?? 0, rejected: row?.rejected ?? 0 };
}

/**
 * @summary Exporta el dataset de aprobaciones de un tenant como JSONL.
 * @description Cada linea es un objeto {prompt, chosen, rejected} listo para
 * DPO (TRL). Devuelve null si no hay al menos `minPairs` pares reales.
 * @param tenantId - Tenant dueño de los drafts.
 * @param options - minPairs: minimo de pares requeridos (default 20).
 * @returns String JSONL o null.
 */
export function exportApprovalDataset(
  tenantId: string,
  options: { minPairs?: number } = {},
): string | null {
  const minPairs = options.minPairs ?? DEFAULT_MIN_PAIRS;
  const pairs = trainingPairsForTenant(tenantId);
  if (pairs.length < minPairs) return null;
  return pairs.map((p) => JSON.stringify(p)).join('\n') + '\n';
}

/**
 * @summary Genera el script Python de entrenamiento (Unsloth QLoRA + DPO).
 * @description Pensado para pegar en Google Colab (runtime GPU T4/A100) o en
 * una GPU local. Carga el modelo base en 4-bit, entrena con DPO sobre el
 * dataset de preferencia {prompt, chosen, rejected} y exporta el adapter a
 * GGUF para servirlo con Ollama. El panel nunca entrena en el servidor.
 * @param options - baseModel: tag de Ollama del modelo base (default
 *   'qwen3:4b'); datasetPath: path del JSONL exportado.
 * @returns Script Python listo para correr, con comentarios en español.
 */
export function trainingScript(options: { baseModel?: string; datasetPath: string }): string {
  const baseModel = options.baseModel ?? DEFAULT_BASE_MODEL;
  const datasetPath = options.datasetPath;
  return `#!/usr/bin/env python3
# -*- coding: utf-8 -*-
# Entrenamiento QLoRA (4-bit) con Unsloth + DPO (TRL) — Reteia LoRA por tenant.
# Dataset: JSONL con una preferencia por linea: {"prompt": ..., "chosen": ..., "rejected": ...}
# Correr en Google Colab (runtime GPU T4/A100) o en una maquina local con GPU NVIDIA.
# El panel Reteia NO entrena en el servidor: solo exporta datos y este script.

# === 1. Dependencias ===
# En Colab, descomentar:
# !pip install "unsloth[colab-new] @ git+https://github.com/unslothai/unsloth.git"
# !pip install "trl>=0.9.0" "peft>=0.11.0" datasets bitsandbytes

import torch
from unsloth import FastLanguageModel, is_bfloat16_supported
from datasets import load_dataset
from trl import DPOConfig, DPOTrainer

# === 2. Modelo base en 4-bit (QLoRA) ===
# Base: ${baseModel} (mismo peso que usa Ollama en el panel).
base_model = "${baseModel.replace(':', '-')}"  # tag local HF; ajustar si usas otro repo
max_seq_length = 2048
dtype = None  # Auto-detect: Float16 para T4, Bfloat16 para A100/H100
load_in_4bit = True

model, tokenizer = FastLanguageModel.from_pretrained(
    model_name=base_model,
    max_seq_length=max_seq_length,
    dtype=dtype,
    load_in_4bit=load_in_4bit,
)

# === 3. LoRA sobre todas las capas lineales ===
model = FastLanguageModel.get_peft_model(
    model,
    r=16,                 # rank del adapter; subir a 32/64 con mas datos
    target_modules=["q_proj", "k_proj", "v_proj", "o_proj",
                    "gate_proj", "up_proj", "down_proj"],
    lora_alpha=16,
    lora_dropout=0,       # Unsloth recomienda 0
    bias="none",
    use_gradient_checkpointing="unsloth",
    random_state=3407,
    use_rslora=False,
)

# === 4. Dataset de preferencia del tenant ===
dataset = load_dataset("json", data_files="${datasetPath}", split="train")
print(f"Pares de entrenamiento: {len(dataset)}")

# === 5. Entrenamiento DPO ===
# DPO ajusta el modelo para PREFERIR la pieza aceptada (chosen) sobre la
# rechazada (rejected) dado el mismo brief (prompt).
trainer = DPOTrainer(
    model=model,
    args=DPOConfig(
        per_device_train_batch_size=2,
        gradient_accumulation_steps=4,     # batch efectivo = 8
        warmup_ratio=0.1,
        num_train_epochs=2,
        learning_rate=5e-5,
        fp16=not is_bfloat16_supported(),
        bf16=is_bfloat16_supported(),
        logging_steps=5,
        optim="adamw_8bit",
        weight_decay=0.01,
        lr_scheduler_type="linear",
        seed=3407,
        output_dir="./lora_adapter_out",
        report_to="none",                  # sin telemetria externa
        # beta bajo = mas desviacion del modelo base; subir si degrada mucho
        beta=0.1,
        max_prompt_length=1024,
        max_length=max_seq_length,
    ),
    train_dataset=dataset,
    processing_class=tokenizer,
)
trainer.train()

# === 6. Exportar el adapter a GGUF (formato de Ollama) ===
# Genera lora_adapter_out/adapter.gguf listo para copiar al servidor Reteia.
model.save_pretrained_gguf("./lora_adapter_out", tokenizer, quantization_method="q4_k_m")

# === 7. Servir el adapter con Ollama (convencion del panel) ===
# El panel pide el modelo "<modelo base>:<nombre adapter>" (p.ej.
# "qwen3:4b:reteia-mi-tenant.gguf"). Para que exista, crear un Modelfile:
#   FROM ${baseModel}
#   ADAPTER ./lora_adapter_out/adapter.gguf
# Y crear el modelo con ESE nombre (en Colab, descomentar; localmente sin "!"):
# !ollama create "${baseModel}:reteia-mi-tenant.gguf" -f Modelfile
#   ollama run "${baseModel}:reteia-mi-tenant.gguf"
#
# Luego registrar el .gguf en el panel: Configuracion → LLM → Adapters LoRA.
# Con el flag lora_adapters ON, las llamadas locales de ese espacio de trabajo
# usan ese modelo solo (sin tocar nada mas).
print("Listo: ./lora_adapter_out/adapter.gguf")
`;
}

/**
 * @summary Validacion basica de un archivo de adapter GGUF.
 * @param name - Nombre del archivo (debe terminar en .gguf).
 * @param sizeBytes - Tamaño en bytes (10 MB - 2 GB).
 * @returns ok + error descriptivo cuando no pasa.
 */
export function validateAdapterFile(
  name: string,
  sizeBytes: number,
): { ok: boolean; error?: string } {
  const trimmed = (name || '').trim();
  if (!trimmed) return { ok: false, error: 'El nombre del archivo es obligatorio.' };
  if (!trimmed.toLowerCase().endsWith('.gguf')) {
    return { ok: false, error: 'El archivo debe tener extension .gguf.' };
  }
  if (!Number.isFinite(sizeBytes) || sizeBytes <= 0) {
    return { ok: false, error: 'El tamaño del archivo no es valido.' };
  }
  if (sizeBytes < ADAPTER_MIN_BYTES) {
    return { ok: false, error: 'El archivo es demasiado chico para un adapter GGUF (< 10 MB).' };
  }
  if (sizeBytes > ADAPTER_MAX_BYTES) {
    return { ok: false, error: 'El archivo es demasiado grande para un adapter GGUF (> 2 GB).' };
  }
  return { ok: true };
}

/**
 * @summary Registra el adapter entrenado de un tenant en app_settings.
 * @param tenantId - Tenant dueño del adapter.
 * @param fields - name, path del .gguf en el servidor y model base usado.
 */
export function registerAdapter(
  tenantId: string,
  fields: { name: string; path: string; model?: string },
): LoraAdapterRecord {
  const record: LoraAdapterRecord = {
    name: fields.name.trim(),
    path: fields.path.trim(),
    model: fields.model?.trim() || DEFAULT_BASE_MODEL,
    created_at: new Date().toISOString(),
  };
  setAppSetting(adapterSettingKey(tenantId), JSON.stringify(record));
  return record;
}

/**
 * @summary Lee el adapter registrado de un tenant (null si no hay).
 */
export function getRegisteredAdapter(tenantId: string): LoraAdapterRecord | null {
  const raw = getAppSetting(adapterSettingKey(tenantId));
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as LoraAdapterRecord;
    if (!parsed || typeof parsed !== 'object' || !parsed.name || !parsed.path) return null;
    return parsed;
  } catch {
    return null;
  }
}

/**
 * @summary Nombre del modelo Ollama que sirve un adapter registrado.
 * @description Convencion (fase 6): `ollama create <model>:<name> -f Modelfile`
 * con `FROM <model>` + `ADAPTER <path>` crea un modelo llamado `<model>:<name>`;
 * el panel pide exactamente ese tag en las llamadas locales del tenant.
 */
export function adapterOllamaName(record: { name: string; model: string }): string {
  return `${record.model}:${record.name}`;
}

/**
 * @summary Adapter LoRA efectivo de un tenant para las llamadas LLM (fase 6).
 * @description Lee `lora_adapter:<tenantId>` de app_settings y valida el
 * registro: shape correcto y name/path/model no vacios. Cualquier falla de
 * resolucion (sin tenant, sin registro, JSON corrupto, campos vacios)
 * devuelve null: el caller usa el modelo base (fail-open en el modelo, nunca
 * se tira la llamada).
 * @param tenantId - Tenant de la llamada (null/undefined = sin adapter).
 * @returns {name, path, model} del adapter, o null.
 */
export function resolveAdapterModelForTenant(
  tenantId: string | null | undefined,
): { name: string; path: string; model: string } | null {
  if (!tenantId || typeof tenantId !== 'string') return null;
  const record = getRegisteredAdapter(tenantId);
  if (!record) return null;
  const name = record.name.trim();
  const path = record.path.trim();
  const model = (record.model || '').trim();
  if (!name || !path || !model) return null;
  return { name, path, model };
}

/**
 * @summary Lista los tenants con adapter registrado (para la vista del dueño).
 * @returns Pares [tenantId, record] ordenados por tenant.
 */
export function listRegisteredAdapters(): { tenantId: string; record: LoraAdapterRecord }[] {
  const rows = db
    .prepare(`SELECT key, value FROM app_settings WHERE key LIKE 'lora_adapter:%' ORDER BY key`)
    .all() as { key: string; value: string }[];
  const out: { tenantId: string; record: LoraAdapterRecord }[] = [];
  for (const row of rows) {
    try {
      const record = JSON.parse(row.value) as LoraAdapterRecord;
      if (record && record.name && record.path) {
        out.push({ tenantId: row.key.slice('lora_adapter:'.length), record });
      }
    } catch {
      // Fila corrupta: se ignora, no rompe la vista.
    }
  }
  return out;
}
