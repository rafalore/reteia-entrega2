/**
 * record-tutorials-lib.test.ts - Unit tests for the tutorial video subtitle
 * and metadata pipeline (scripts/record-tutorials-lib.ts).
 *
 * Runs the smoke pipeline end-to-end with a MOCKED recorder (no Playwright,
 * no Chromium, no ffmpeg, no running panel): a dummy video file plus a fixed
 * step trace go through the same finalizeFlow() the real script uses, and the
 * generated .vtt cues and metadata.json are validated.
 *
 * Project: Reteia (comway-panel)
 * Author: Reteia Team
 * License: MIT
 */
import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  buildMetadata,
  buildSubtitles,
  buildVtt,
  finalizeFlow,
  vttTimestamp,
  type NarrationMap,
  type StepTraceEntry,
} from './record-tutorials-lib';

/**
 * Grabadora mock: mismo "contrato de salida" que Playwright + el step trace
 * real (un archivo de video + una lista de steps con timestamps). Escribe un
 * .mp4 dummy para simular la grabación sin tocar Chromium ni ffmpeg.
 */
async function mockRecord(outDir: string, flowId: string): Promise<{
  videoPath: string;
  stepTrace: StepTraceEntry[];
  durationSeconds: number;
}> {
  await mkdir(outDir, { recursive: true });
  const videoPath = path.join(outDir, `${flowId}.mp4`);
  await writeFile(videoPath, Buffer.from([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70])); // ftyp box mínimo
  let cursor = 0;
  const labels: [string, string][] = [
    ['Bienvenido al tutorial de Reteia.', 'Welcome to the Reteia tutorial.'],
    ['Entrá con tu usuario y código de seguridad.', 'Log in with your user and security code.'],
    ['Generá tu primer post con IA.', 'Generate your first post with AI.'],
  ];
  const stepTrace = labels.map(([labelEs, labelEn], i) => {
    const startMs = cursor;
    cursor += 3000 + i * 500;
    return { labelEs, labelEn, startMs, endMs: cursor };
  });
  return { videoPath, stepTrace, durationSeconds: cursor / 1000 };
}

const CUE_RE = /^(\d{2}):(\d{2}):(\d{2})\.(\d{3}) --> (\d{2}):(\d{2}):(\d{2})\.(\d{3})$/;

function parseVttCues(vtt: string) {
  const lines = vtt.split('\n');
  expect(lines[0]).toBe('WEBVTT');
  const cues: { startMs: number; endMs: number; text: string }[] = [];
  for (let i = 0; i < lines.length; i++) {
    const m = CUE_RE.exec(lines[i]);
    if (!m) continue;
    const toMs = (h: string, min: string, s: string, ms: string) =>
      Number(h) * 3_600_000 + Number(min) * 60_000 + Number(s) * 1000 + Number(ms);
    cues.push({
      startMs: toMs(m[1], m[2], m[3], m[4]),
      endMs: toMs(m[5], m[6], m[7], m[8]),
      text: lines[i + 1] ?? '',
    });
  }
  return cues;
}

describe('record-tutorials-lib', () => {
  describe('vttTimestamp', () => {
    it('formatea segundos como HH:MM:SS.mmm', () => {
      expect(vttTimestamp(0)).toBe('00:00:00.000');
      expect(vttTimestamp(61.5)).toBe('00:01:01.500');
      expect(vttTimestamp(3661.25)).toBe('01:01:01.250');
    });

    it('no produce timestamps negativos', () => {
      expect(vttTimestamp(-3)).toBe('00:00:00.000');
    });
  });

  describe('buildVtt', () => {
    it('genera un documento WEBVTT con header NOTE y las cues', () => {
      const vtt = buildVtt(
        [
          { start: 0, end: 3, text: 'Hola' },
          { start: 3, end: 6.5, text: 'Mundo' },
        ],
        'test',
      );
      const cues = parseVttCues(vtt);
      expect(cues).toHaveLength(2);
      expect(cues[0].text).toBe('Hola');
      expect(cues[1].text).toBe('Mundo');
    });
  });

  describe('buildSubtitles', () => {
    const trace: StepTraceEntry[] = [
      { labelEs: 'Label ES uno', labelEn: 'Label EN one', startMs: 0, endMs: 3000 },
      { labelEs: 'Label ES dos', labelEn: 'Label EN two', startMs: 3000, endMs: 6000 },
    ];

    it('usa la narración del LLM cuando existe para ambos idiomas', () => {
      const narration: NarrationMap = {
        '0': { es: 'Narración ES uno', en: 'Narration EN one' },
        '1': { es: 'Narración ES dos', en: 'Narration EN two' },
      };
      const { es, en } = buildSubtitles(trace, narration);
      expect(es.map((s) => s.text)).toEqual(['Narración ES uno', 'Narración ES dos']);
      expect(en.map((s) => s.text)).toEqual(['Narration EN one', 'Narration EN two']);
    });

    it('cae a los labels de cada idioma cuando no hay narración', () => {
      const { es, en } = buildSubtitles(trace, null);
      expect(es.map((s) => s.text)).toEqual(['Label ES uno', 'Label ES dos']);
      expect(en.map((s) => s.text)).toEqual(['Label EN one', 'Label EN two']);
    });

    it('cae al label EN del step si la narración no trae traducción', () => {
      const narration: NarrationMap = { '0': { es: 'Solo ES' } };
      const { en } = buildSubtitles(trace, narration);
      expect(en[0].text).toBe('Label EN one');
      expect(en[1].text).toBe('Label EN two');
    });

    it('respeta las ventanas de tiempo del step trace', () => {
      const { es } = buildSubtitles(trace, null);
      expect(es[0]).toMatchObject({ start: 0, end: 3 });
      expect(es[1]).toMatchObject({ start: 3, end: 6 });
    });
  });

  describe('buildMetadata', () => {
    it('arma el metadata con los campos requeridos del backlog', () => {
      const meta = buildMetadata({
        title: 'Título',
        description: 'Desc',
        durationSeconds: 42.36,
        file: 'flow.mp4',
        sizeBytes: 1234,
        subtitles: ['flow.es.vtt', 'flow.en.vtt'],
        mode: 'smoke',
        generatedAt: new Date('2026-09-06T00:00:00Z'),
      });
      expect(meta).toEqual({
        title: 'Título',
        description: 'Desc',
        generated_at: '2026-09-06T00:00:00.000Z',
        duration_seconds: 42.4,
        file: 'flow.mp4',
        size_bytes: 1234,
        resolution: '1920x1080',
        subtitles: ['flow.es.vtt', 'flow.en.vtt'],
        mode: 'smoke',
      });
    });
  });

  describe('pipeline smoke con grabador mock', () => {
    const outDir = path.join(tmpdir(), `reteia-record-test-${process.pid}`);
    let recording: Awaited<ReturnType<typeof mockRecord>>;

    beforeAll(async () => {
      // Grabación simulada: video dummy + step trace fijo (sin Chromium/ffmpeg).
      recording = await mockRecord(outDir, 'smoke-flow');
      const narration: NarrationMap = {
        '0': { es: 'Te damos la bienvenida.', en: 'Welcome to this tutorial.' },
        '1': { es: 'Iniciá sesión con tu código.', en: 'Log in with your security code.' },
        '2': { es: 'Generá contenido con IA.', en: 'Generate AI content.' },
      };
      await finalizeFlow({
        videosDir: outDir,
        flowId: 'smoke-flow',
        title: 'Flujo smoke',
        description: 'Pipeline de prueba con grabador mock.',
        videoFileName: 'smoke-flow.mp4',
        videoSizeBytes: 8,
        durationSeconds: recording.durationSeconds,
        stepTrace: recording.stepTrace,
        narration,
        mode: 'smoke',
      });
    });

    afterAll(async () => {
      await rm(outDir, { recursive: true, force: true });
    });

    it('el video dummy existe en el directorio de salida', async () => {
      const stat = await Bun.file(recording.videoPath).stat();
      expect(stat.size).toBeGreaterThan(0);
    });

    it('genera .vtt ES y EN con cues válidas, ordenadas y con texto', async () => {
      for (const lang of ['es', 'en']) {
        const vtt = await readFile(path.join(outDir, `smoke-flow.${lang}.vtt`), 'utf8');
        const cues = parseVttCues(vtt);
        expect(cues).toHaveLength(recording.stepTrace.length);
        for (let i = 0; i < cues.length; i++) {
          expect(cues[i].endMs).toBeGreaterThan(cues[i].startMs);
          expect(cues[i].text.trim().length).toBeGreaterThan(0);
          expect(cues[i].text).not.toContain('-->');
          if (i > 0) expect(cues[i].startMs).toBeGreaterThanOrEqual(cues[i - 1].endMs);
        }
      }
    });

    it('la pista ES usa la narración y la EN la traducción', async () => {
      const es = parseVttCues(await readFile(path.join(outDir, 'smoke-flow.es.vtt'), 'utf8'));
      const en = parseVttCues(await readFile(path.join(outDir, 'smoke-flow.en.vtt'), 'utf8'));
      expect(es[0].text).toBe('Te damos la bienvenida.');
      expect(en[0].text).toBe('Welcome to this tutorial.');
    });

    it('escribe un metadata.json bien formado', async () => {
      const raw = await readFile(path.join(outDir, 'smoke-flow.metadata.json'), 'utf8');
      const meta = JSON.parse(raw);
      expect(meta.title).toBe('Flujo smoke');
      expect(meta.mode).toBe('smoke');
      expect(meta.duration_seconds).toBeCloseTo(recording.durationSeconds, 1);
      expect(meta.file).toBe('smoke-flow.mp4');
      expect(meta.resolution).toBe('1920x1080');
      expect(meta.subtitles).toEqual(['smoke-flow.es.vtt', 'smoke-flow.en.vtt']);
      expect(Number.isFinite(Date.parse(meta.generated_at))).toBe(true);
    });

    it('falla con mensaje claro si el step trace está vacío', () => {
      expect(
        finalizeFlow({
          videosDir: outDir,
          flowId: 'broken',
          title: 'T',
          description: 'D',
          videoFileName: 'broken.mp4',
          videoSizeBytes: 1,
          durationSeconds: 10,
          stepTrace: [],
          narration: null,
        }),
      ).rejects.toThrow(/step trace.*vacío/i);
    });
  });
});
