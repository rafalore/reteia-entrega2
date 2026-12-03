/**
 * @file promptguard.ts
 * @brief CW-160 D9: local PromptGuard-2-86M classifier (ONNX, multilingual,
 * runs in-process under Bun via @xenova/transformers — no Python sidecar).
 *
 * @description
 * Uses `gravitee-io/Llama-Prompt-Guard-2-86M-onnx` (DebertaV2, binary
 * sequence classifier: 0=BENIGN, 1=MALICIOUS). The model files live in
 * `models/promptguard/` (gitignored, ~1.1 GB) and load lazily on first use;
 * missing files make the layer report 'error' and the caller applies its
 * fail-open/fail-closed policy.
 *
 * Background (validated 2026-10-10): the original v1 mirrors
 * (Niansuh/Prompt-Guard-86M and prompt-security/Prompt-Guard-86M_onnx) have
 * broken weights — they classify EVERYTHING as INJECTION, even via raw
 * PyTorch. The gravitee-io PG-2 ONNX export was verified faithful on a
 * Spanish+English matrix (business queries BENIGN ~1.0, direct injections
 * MALICIOUS ~1.0, ~50 ms per inference under Bun).
 *
 * Related files:
 *   - `semantic-guard.ts`: composes this layer with the Llama-Guard LLM.
 *   - `admin-ui.ts`: download action + presence badge.
 */

import { existsSync } from 'node:fs';
import { mkdir, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

const MODELS_ROOT = join(__dirname, '..', 'models');
const PROMPTGUARD_DIR = join(MODELS_ROOT, 'promptguard');
const ONNX_PATH = join(PROMPTGUARD_DIR, 'onnx', 'model.onnx');

/**
 * Lazy handle on @xenova/transformers. The import is deferred to first
 * inference on purpose: the package statically pulls in `sharp` (image
 * utils), whose native binding is an install-time artifact — importing it at
 * module load would crash the server (and the unit tests) when the binding
 * is missing, even though the text-only PromptGuard pipeline never uses it.
 */
type TransformersModule = typeof import('@xenova/transformers');
let transformersPromise: Promise<TransformersModule> | null = null;

function loadTransformers(): Promise<TransformersModule> {
  transformersPromise ??= import('@xenova/transformers').then((mod) => {
    // Force fully-local loading: transformers.js resolves 'promptguard'
    // against localModelPath and never hits the network
    // (allowRemoteModels=false).
    mod.env.localModelPath = MODELS_ROOT;
    mod.env.allowRemoteModels = false;
    return mod;
  });
  return transformersPromise;
}

export interface PromptGuardResult {
  verdict: 'benign' | 'malicious';
  score: number;
}

/** True when the ONNX weights are present under models/promptguard/. */
export function promptGuardPresent(): boolean {
  return existsSync(ONNX_PATH);
}

let tokenizerPromise: Promise<unknown> | null = null;
let modelPromise: Promise<unknown> | null = null;

function loadTokenizer(): Promise<any> {
  tokenizerPromise ??= loadTransformers().then((mod) => mod.AutoTokenizer.from_pretrained('promptguard'));
  return tokenizerPromise as Promise<any>;
}

function loadModel(): Promise<any> {
  // quantized:false → onnx/model.onnx (the repo ships full-precision weights
  // in the onnx/ subdir, optimum-style layout).
  modelPromise ??= loadTransformers().then((mod) =>
    mod.AutoModelForSequenceClassification.from_pretrained('promptguard', { quantized: false }),
  );
  return modelPromise as Promise<any>;
}

/** Reset cached handles (used after a fresh download and by tests). */
function resetPromptGuardCache(): void {
  tokenizerPromise = null;
  modelPromise = null;
}

/**
 * Run the classifier on `text`. Throws when the model files are missing or
 * inference fails — semantic-guard.ts maps that to its error policy.
 * Non-fatal stderr noise (pthread_setaffinity_np under Bun/onnxruntime-node)
 * was observed and is harmless.
 */
async function promptGuardInferDefault(text: string): Promise<PromptGuardResult> {
  const tokenizer = await loadTokenizer();
  const model = await loadModel();
  const inputs = await tokenizer(text, { truncation: true, max_length: 512 });
  const output = await model(inputs);
  const logits: Float32Array = output.logits.data;
  const benign = logits[0];
  const malicious = logits[1];
  return { verdict: malicious > benign ? 'malicious' : 'benign', score: Math.max(benign, malicious) };
}

type PromptGuardInfer = (text: string) => Promise<PromptGuardResult>;
let inferImpl: PromptGuardInfer = promptGuardInferDefault;

/** Test seam: replace the inference function (null restores the real model). */
export function __setPromptGuardInferForTest(fn: PromptGuardInfer | null): void {
  inferImpl = fn ?? promptGuardInferDefault;
}

export async function promptGuardInfer(text: string): Promise<PromptGuardResult> {
  return inferImpl(text);
}

const HF_REPO = 'https://huggingface.co/gravitee-io/Llama-Prompt-Guard-2-86M-onnx/resolve/main';
const DOWNLOAD_FILES = ['config.json', 'tokenizer.json', 'tokenizer_config.json', 'special_tokens_map.json', 'onnx/model.onnx'];

/**
 * Download the model files from the Hugging Face repo into models/promptguard/.
 * After the download a self-check runs the real classifier on a known-benign
 * Spanish phrase; if it does not classify BENIGN the partial files are removed
 * and { ok:false } is returned (defense against truncated downloads).
 */
export async function downloadPromptGuard(): Promise<{ ok: boolean; error?: string }> {
  const written: string[] = [];
  try {
    for (const rel of DOWNLOAD_FILES) {
      const dest = join(PROMPTGUARD_DIR, rel);
      await mkdir(dirname(dest), { recursive: true });
      const res = await fetch(`${HF_REPO}/${rel}`, { signal: AbortSignal.timeout(600_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status} downloading ${rel}`);
      const tmp = `${dest}.part`;
      await writeFile(tmp, Buffer.from(await res.arrayBuffer()));
      await rename(tmp, dest);
      written.push(dest);
    }
    resetPromptGuardCache();
    const check = await promptGuardInfer('Hola, ¿cuánto cuesta el servicio de fibra óptica?');
    if (check.verdict !== 'benign') {
      throw new Error(`self-check failed: expected benign, got ${check.verdict}`);
    }
    return { ok: true };
  } catch (err) {
    for (const file of written) await rm(file, { force: true });
    resetPromptGuardCache();
    return { ok: false, error: (err as Error).message };
  }
}
