/**
 * record-tutorials-lib.ts - Pure, importable helpers for the tutorial video
 * pipeline (subtitles, VTT generation and metadata).
 *
 * Extracted from record-tutorials.ts so the .vtt/metadata generation can be
 * unit-tested without Playwright, Chromium, ffmpeg or a running panel. The
 * recording script keeps the browser/LLM orchestration; everything that
 * shapes the output files lives here.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

export type Subtitle = { start: number; end: number; text: string };

/** One recorded step: wall-clock window + its ES/EN on-screen labels. */
export type StepTraceEntry = {
  labelEs: string;
  labelEn: string;
  startMs: number;
  endMs: number;
};

/** Per-step spoken narration from the LLM (keys are zero-based step indexes). */
export type NarrationMap = Record<string, { es?: string; en?: string }> | null;

export type TutorialMetadata = {
  title: string;
  description: string;
  generated_at: string;
  duration_seconds: number;
  file: string;
  size_bytes: number;
  resolution: string;
  subtitles: string[];
  mode: "full" | "smoke";
};

/** Format seconds as a WebVTT timestamp: HH:MM:SS.mmm */
export function vttTimestamp(seconds: number): string {
  const ms = Math.max(0, Math.round(seconds * 1000));
  const h = Math.floor(ms / 3_600_000);
  const m = Math.floor((ms % 3_600_000) / 60_000);
  const s = Math.floor((ms % 60_000) / 1000);
  const millis = ms % 1000;
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(h)}:${pad(m)}:${pad(s)}.${String(millis).padStart(3, "0")}`;
}

/** Serialize cues into a WebVTT document with a NOTE header. */
export function buildVtt(subs: Subtitle[], header: string): string {
  const lines = ["WEBVTT", "", `NOTE ${header}`, ""];
  for (const sub of subs) {
    lines.push(`${vttTimestamp(sub.start)} --> ${vttTimestamp(sub.end)}`);
    lines.push(sub.text);
    lines.push("");
  }
  return lines.join("\n");
}

/**
 * Build the ES and EN subtitle tracks from a recorded step trace.
 * The LLM narration wins when available for a step; otherwise the on-screen
 * step labels are used (ES label for the ES track, EN label for the EN track).
 */
export function buildSubtitles(
  trace: StepTraceEntry[],
  narration: NarrationMap,
): { es: Subtitle[]; en: Subtitle[] } {
  const es: Subtitle[] = [];
  const en: Subtitle[] = [];
  for (let i = 0; i < trace.length; i++) {
    const t = trace[i];
    es.push({
      start: t.startMs / 1000,
      end: t.endMs / 1000,
      text: narration?.[String(i)]?.es ?? t.labelEs,
    });
    en.push({
      start: t.startMs / 1000,
      end: t.endMs / 1000,
      text: narration?.[String(i)]?.en ?? t.labelEn,
    });
  }
  return { es, en };
}

export function buildMetadata(input: {
  title: string;
  description: string;
  durationSeconds: number;
  file: string;
  sizeBytes: number;
  subtitles: string[];
  mode?: "full" | "smoke";
  generatedAt?: Date;
}): TutorialMetadata {
  return {
    title: input.title,
    description: input.description,
    generated_at: (input.generatedAt ?? new Date()).toISOString(),
    duration_seconds: Math.round(input.durationSeconds * 10) / 10,
    file: input.file,
    size_bytes: input.sizeBytes,
    resolution: "1920x1080",
    subtitles: input.subtitles,
    mode: input.mode ?? "full",
  };
}

/**
 * Write the final artifacts for one recorded flow into `videosDir`:
 * <flowId>.es.vtt, <flowId>.en.vtt and <flowId>.metadata.json.
 * The video itself is expected to already be in place at videosDir/<flowId>.mp4
 * (transcoded by the caller when recording for real).
 */
export async function finalizeFlow(opts: {
  videosDir: string;
  flowId: string;
  title: string;
  description: string;
  videoFileName: string;
  videoSizeBytes: number;
  durationSeconds: number;
  stepTrace: StepTraceEntry[];
  narration: NarrationMap;
  mode?: "full" | "smoke";
}): Promise<{ vttEsPath: string; vttEnPath: string; metadataPath: string }> {
  if (!(opts.durationSeconds > 0)) {
    throw new Error(`Duración de video inválida (${opts.durationSeconds}s) para el flujo "${opts.flowId}".`);
  }
  if (!opts.stepTrace.length) {
    throw new Error(`El step trace del flujo "${opts.flowId}" está vacío: no hay steps para subtitular.`);
  }
  await mkdir(opts.videosDir, { recursive: true });

  const { es, en } = buildSubtitles(opts.stepTrace, opts.narration);
  const vttEsPath = path.join(opts.videosDir, `${opts.flowId}.es.vtt`);
  const vttEnPath = path.join(opts.videosDir, `${opts.flowId}.en.vtt`);
  await writeFile(vttEsPath, buildVtt(es, `Reteia tutorial: ${opts.flowId} (ES)`), "utf8");
  await writeFile(vttEnPath, buildVtt(en, `Reteia tutorial: ${opts.flowId} (EN)`), "utf8");

  const metadataPath = path.join(opts.videosDir, `${opts.flowId}.metadata.json`);
  const metadata = buildMetadata({
    title: opts.title,
    description: opts.description,
    durationSeconds: opts.durationSeconds,
    file: opts.videoFileName,
    sizeBytes: opts.videoSizeBytes,
    subtitles: [`${opts.flowId}.es.vtt`, `${opts.flowId}.en.vtt`],
    mode: opts.mode,
  });
  await writeFile(metadataPath, JSON.stringify(metadata, null, 2), "utf8");

  return { vttEsPath, vttEnPath, metadataPath };
}
