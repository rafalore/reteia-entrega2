#!/usr/bin/env bun
/**
 * record-tutorials.ts — Record scripted tutorial videos from the Reteia admin UI.
 *
 * Usage:
 *   bun scripts/record-tutorials.ts [quick-start|connect-social] [--keep-demo-data] [--smoke]
 *
 * Flags:
 *   --keep-demo-data  Skip the demo-data cleanup (drafts/account created while recording).
 *   --smoke           Record only the "quick-start" flow with shortened step
 *                     pauses to validate the full pipeline (record → transcribe
 *                     → subtitle → metadata) as fast as possible.
 *   --probe           Only run the health checks, exit before launching a browser.
 *
 * Produces, per flow, in `docs/videos/`:
 *   <flow>.mp4        (H.264, 1920x1080, yuv420p)
 *   <flow>.es.vtt     (Spanish subtitles)
 *   <flow>.en.vtt     (English subtitles)
 *   <flow>.metadata.json
 *
 * No whisper model is available on the local Ollama, so narration is generated
 * via LLM (local Ollama → optional OpenRouter → step-label fallback), and the
 * subtitle timings are derived from the recorded step trace rather than ASR.
 * Nothing is posted to any real social network: the Bluesky form is left
 * unsubmitted and demo DB rows are removed afterwards.
 */
import { mkdir, rm, writeFile, readdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { Database } from "bun:sqlite";
import { finalizeFlow, type StepTraceEntry } from "./record-tutorials-lib";

const PANEL_ROOT = path.resolve(import.meta.dir, "..");
const VIDEOS_DIR = path.join(PANEL_ROOT, "docs", "videos");
const PENDING_PATH = path.join(PANEL_ROOT, "docs", "reference", "SCREENSHOTS_PENDING.md");
const BASE_URL = (process.env.PANEL_URL ?? "http://127.0.0.1:4322").replace(/\/$/, "");
const DB_PATH = path.join(PANEL_ROOT, "database", "panel.db");
const USERNAME = process.env.PANEL_ADMIN_USER ?? "helpadmin";
const PASSWORD = process.env.PANEL_ADMIN_PASSWORD ?? "ComwayHelp2026!";
const TOTP_SECRET = process.env.PANEL_ADMIN_TOTP ?? "JBSWY3DPEHPK3PXP";
const KEEP_DEMO_DATA = process.argv.includes("--keep-demo-data");
const PROBE_ONLY = process.argv.includes("--probe");
const SMOKE = process.argv.includes("--smoke");
// Smoke mode shortens every step pause to validate the pipeline end-to-end fast.
const STEP_PAUSE_SCALE = SMOKE ? 0.25 : 1;
const MIN_STEP_PAUSE_MS = SMOKE ? 800 : 0;
const MAX_RUN_SECONDS = SMOKE ? 420 : 900;

const DEMO_BSKY_HANDLE = "reteia-demo.bsky.social";

type StepKind = "goto" | "act" | "info";
type Step = {
  kind: StepKind;
  labelEs: string;
  labelEn: string;
  hintEs: string;
  hintEn: string;
  duration?: number;
  run?: (ctx: Ctx) => Promise<void>;
};

type Ctx = {
  page: import("playwright").Page;
  browser: import("playwright").Browser;
  context: import("playwright").BrowserContext;
  browserName: string;
  stepTrace: StepTraceEntry[];
};

let pendingVideosRaw = "";
if (existsSync(PENDING_PATH)) pendingVideosRaw = await Bun.file(PENDING_PATH).text();

async function getBrowser() {
  const pw = await import("playwright");
  return { pw, browser: await pw.chromium.launch({ headless: true }), browserName: "chromium" };
}

function base32Decode(secret: string): Buffer {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const clean = secret.toUpperCase().replace(/[^A-Z2-7]/g, "");
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of clean) {
    value = (value << 5) | alphabet.indexOf(ch);
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

function totp(secret: string, timestamp = Date.now()): string {
  const key = base32Decode(secret);
  const counter = Math.floor(timestamp / 1000 / 30);
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64BE(BigInt(counter));
  const hmac = new Bun.CryptoHasher("sha1", key).update(buf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const code = ((hmac[offset] & 0x7f) << 24 | (hmac[offset + 1] & 0xff) << 16 | (hmac[offset + 2] & 0xff) << 8 | (hmac[offset + 3] & 0xff)) % 1_000_000;
  return String(code).padStart(6, "0");
}

async function loginViaFetch(): Promise<{ cookies: { name: string; value: string }[] }> {
  const res = await fetch(`${BASE_URL}/admin/login`, {
    method: "POST",
    redirect: "manual",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ username: USERNAME, password: PASSWORD, token: totp(TOTP_SECRET), website: "" }),
  });
  if (res.status !== 302) {
    const body = (await res.text()).slice(0, 500);
    throw new Error(`Login failed: status ${res.status}. Body: ${body}`);
  }
  const setCookies = res.headers.getSetCookie();
  const cookies: { name: string; value: string }[] = [];
  for (const sc of setCookies) {
    const [pair] = sc.split(";");
    const idx = pair.indexOf("=");
    if (idx > 0) cookies.push({ name: pair.slice(0, idx).trim(), value: pair.slice(idx + 1).trim() });
  }
  if (!cookies.length) throw new Error("Login succeeded (302) but no session cookie was set.");
  return { cookies };
}

async function dismissOverlays(page: import("playwright").Page) {
  try {
    const tour = page.locator("#tour-overlay .tour-close").first();
    if (await tour.isVisible({ timeout: 1500 }).catch(() => false)) await tour.click({ timeout: 2000 });
    const banner = page.locator("button[data-consent='reject']").first();
    if (await banner.isVisible({ timeout: 1500 }).catch(() => false)) await banner.click({ timeout: 2000 });
  } catch {
    /* no overlay */
  }
}

async function typeSlow(locator: import("playwright").Locator, text: string) {
  await locator.click({ timeout: 10_000 });
  for (const ch of text) {
    await locator.pressSequentially(ch, { delay: 18 });
  }
}

const GENERATE_TOPIC = "5 mitos sobre fibra óptica en empresas";

/**
 * One full generation attempt: submit the topic, wait for the job, poll its
 * status and save the result as a draft. Throws with the real error message
 * when the job fails so the caller can decide whether to retry.
 */
async function generateAndSave(page: import("playwright").Page, attempt: number) {
  await page.goto(`${BASE_URL}/admin/generate`, { waitUntil: "domcontentloaded", timeout: 30_000 });
  await dismissOverlays(page);
  await page.waitForSelector("#topic-input", { timeout: 15_000 });
  // Fast fill on retries — the typing was already shown in step 4.
  await page.fill("#topic-input", GENERATE_TOPIC);
  // El POST del formulario puede tardar mas de 30s (busqueda de contexto del
  // sitio antes de crear el job), asi que el click no espera la navegacion;
  // el waitForURL de abajo la espera con timeout generoso.
  await page.click("#generate-btn", { noWaitAfter: true, timeout: 15_000 });

  let jobUrl: string;
  try {
    await page.waitForURL(/\/admin\/generate\/job\//, { timeout: 90_000 });
    jobUrl = page.url();
  } catch {
    // Likely the anti-repetition warning blocked the submit; acknowledge it
    // and try once more.
    const confirm = page.locator("input[name='confirm_repetition']");
    if (await confirm.isVisible({ timeout: 3_000 }).catch(() => false)) {
      await confirm.check();
      await page.click("#generate-btn", { noWaitAfter: true, timeout: 15_000 });
      await page.waitForURL(/\/admin\/generate\/job\//, { timeout: 90_000 });
      jobUrl = page.url();
    } else {
      throw new Error(`Attempt ${attempt}: no redirect to job page after clicking generate.`);
    }
  }
  await dismissOverlays(page);
  const jobId = jobUrl.match(/\/admin\/generate\/job\/(\d+)/)?.[1];
  if (!jobId) throw new Error(`Attempt ${attempt}: could not parse job id from ${jobUrl}`);
  const deadline = Date.now() + 240_000;
  for (;;) {
    const res = await page.request.get(`${BASE_URL}/admin/generate/job/${jobId}/status`);
    const data = await res.json().catch(() => null) as { status?: string; error_message?: string | null } | null;
    if (data && data.status !== "running") {
      if (data.status === "error") throw new Error(`Job ${jobId} failed: ${data.error_message ?? "(sin mensaje)"}`);
      break;
    }
    if (Date.now() > deadline) throw new Error(`Job ${jobId} timed out after 240s (status=${data?.status}).`);
    await page.waitForTimeout(3000);
  }
  const saveBtn = page.locator("form[action='/admin/generate/save'] button").first();
  await saveBtn.waitFor({ state: "visible", timeout: 60_000 });
  await dismissOverlays(page);
  await saveBtn.click({ timeout: 15_000 });
  await page.waitForURL(/\/admin\/review/, { timeout: 30_000 });
  await dismissOverlays(page);
  await page.waitForSelector(".drafts-grid, .drafts-list, main", { timeout: 15_000 });
}

/** Insert a demo Bluesky account row so the connect form has context. */
function insertDemoAccount(): number {
  const db = new Database(DB_PATH);
  try {
    db.prepare("DELETE FROM bluesky_accounts WHERE handle = ?").run(DEMO_BSKY_HANDLE);
    const res = db
      .prepare(
        "INSERT INTO bluesky_accounts (handle, app_password, access_token, status) VALUES (?, ?, ?, 'active')",
      )
      .run(DEMO_BSKY_HANDLE, "demo-app-password", "demo-access-token");
    return Number(res.lastInsertRowid);
  } finally {
    db.close();
  }
}

/** Remove all demo rows created during recording (drafts created after `maxDraftIdBefore`, their publications, and the demo account). */
function cleanupDemoData(maxDraftIdBefore: number) {
  const db = new Database(DB_PATH);
  try {
    db.prepare("DELETE FROM publications WHERE draft_id > ?").run(maxDraftIdBefore);
    db.prepare("DELETE FROM drafts WHERE id > ?").run(maxDraftIdBefore);
    db.prepare("DELETE FROM bluesky_accounts WHERE handle = ?").run(DEMO_BSKY_HANDLE);
  } finally {
    db.close();
  }
}

function maxDraftId(): number {
  const db = new Database(DB_PATH, { readonly: true });
  try {
    const row = db.query("SELECT COALESCE(MAX(id), 0) AS max_id FROM drafts").get() as { max_id: number };
    return row.max_id;
  } finally {
    db.close();
  }
}

// ---------------------------------------------------------------------------
// Narration
// ---------------------------------------------------------------------------

async function generateNarration(stepLabels: { labelEs: string; labelEn: string }[], flowTitle: string): Promise<Record<string, { es: string; en: string }> | null> {
  const prompt = [
    `You are writing the narration for a silent tutorial video titled "${flowTitle}".`,
    `There are ${stepLabels.length} steps. For EACH step, write one short spoken sentence in Spanish (Latin American, "tuteo", informal, max 16 words) and its English translation.`,
    "Return STRICT JSON only: an object mapping zero-based step index (as string) to { \"es\": string, \"en\": string }.",
    "Steps:",
    ...stepLabels.map((s, i) => `${i}. ${s.labelEn}`),
  ].join("\n");

  const ollamaBase = process.env.OLLAMA_BASE_URL ?? "http://192.168.200.2:11435";
  const ollamaKey = process.env.OLLAMA_API_KEY;
  const ollamaModel = process.env.DOCS_AUTOMATION_OLLAMA_MODEL ?? "comway-default";

  try {
    const res = await fetch(`${ollamaBase}/api/chat`, {
      method: "POST",
      headers: { "content-type": "application/json", ...(ollamaKey ? { authorization: `Bearer ${ollamaKey}` } : {}) },
      body: JSON.stringify({
        model: ollamaModel,
        messages: [
          { role: "system", content: "You reply with strict JSON only, no markdown fences." },
          { role: "user", content: prompt },
        ],
        stream: false,
        format: "json",
      }),
      signal: AbortSignal.timeout(60_000),
    });
    if (res.ok) {
      const data = (await res.json()) as { message?: { content?: string } };
      const content = data.message?.content ?? "";
      const parsed = JSON.parse(content) as Record<string, { es?: string; en?: string }>;
      const out: Record<string, { es: string; en: string }> = {};
      for (const [k, v] of Object.entries(parsed)) {
        if (v.es) out[k] = { es: v.es, en: v.en ?? v.es };
      }
      if (Object.keys(out).length === stepLabels.length) return out;
    }
  } catch {
    /* fall through */
  }

  const openRouterKey = process.env.OPENROUTER_API_KEY;
  if (openRouterKey) {
    try {
      const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${openRouterKey}` },
        body: JSON.stringify({
          model: "openai/gpt-4o-mini",
          response_format: { type: "json_object" },
          messages: [
            { role: "system", content: "You reply with strict JSON only." },
            { role: "user", content: prompt },
          ],
        }),
        signal: AbortSignal.timeout(60_000),
      });
      if (res.ok) {
        const data = (await res.json()) as { choices?: { message?: { content?: string } }[] };
        const content = data.choices?.[0]?.message?.content ?? "";
        const parsed = JSON.parse(content) as Record<string, { es?: string; en?: string }>;
        const out: Record<string, { es: string; en: string }> = {};
        for (const [k, v] of Object.entries(parsed)) {
          if (v.es) out[k] = { es: v.es, en: v.en ?? v.es };
        }
        if (Object.keys(out).length === stepLabels.length) return out;
      }
    } catch {
      /* fall through */
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// Video post-processing
// ---------------------------------------------------------------------------

async function transcodeToMp4(webmPath: string, mp4Path: string): Promise<void> {
  const proc = Bun.spawn(["ffmpeg", "-y", "-i", webmPath, "-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", "medium", "-crf", "23", "-movflags", "+faststart", mp4Path], {
    stdout: "pipe",
    stderr: "pipe",
  });
  const [out, err] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text()]);
  const code = await proc.exited;
  if (code !== 0) throw new Error(`ffmpeg failed (${code}): ${err.slice(-800) || out.slice(-800)}`);
}

async function probeDurationSeconds(filePath: string): Promise<number> {
  const proc = Bun.spawn(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "default=noprint_wrappers=1:nokey=1", filePath], {
    stdout: "pipe",
    stderr: "pipe",
  });
  const out = await new Response(proc.stdout).text();
  await proc.exited;
  return Number.parseFloat(out.trim()) || 0;
}

// ---------------------------------------------------------------------------
// Flow definitions
// ---------------------------------------------------------------------------

// Compartido entre pasos: el id del draft aprobado (el paso 7 pierde la URL al
// redirigir a /admin/review tras approve-admin, y el paso 8 lo necesita).
let approvedDraftId: string | undefined;

const QUICK_START_STEPS: Step[] = [
  {
    kind: "info",
    labelEs: "Bienvenido. En este video vas a publicar tu primer post con Reteia, de principio a fin.",
    labelEn: "Welcome. In this video you will publish your first post with Reteia, from start to finish.",
    hintEs: "Pantalla de bienvenida con logo y título del tutorial.",
    hintEn: "Welcome screen with logo and tutorial title.",
    duration: 4000,
  },
  {
    kind: "act",
    labelEs: "Entrá a /admin/login con tu usuario, contraseña y código de seguridad.",
    labelEn: "Go to /admin/login with your username, password and security code.",
    hintEs: "Formulario de login visible con campos completados (sin enviar).",
    hintEn: "Login form visible with filled fields (not submitted).",
    duration: 4000,
    run: async ({ page }) => {
      await page.goto(`${BASE_URL}/admin/login`, { waitUntil: "domcontentloaded", timeout: 30_000 });
      await dismissOverlays(page);
      await page.waitForSelector("input[name='token']", { timeout: 15_000 });
      await typeSlow(page.locator("input[name='username']"), USERNAME);
      await typeSlow(page.locator("input[name='password']"), PASSWORD);
      await typeSlow(page.locator("input[name='token']"), "123456");
      await page.waitForTimeout(800);
    },
  },
  {
    kind: "info",
    labelEs: "Una vez dentro, vas a ver el panel principal con el estado de todo el sistema.",
    labelEn: "Once inside, you will see the main dashboard with the whole system status.",
    hintEs: "Dashboard /admin visible con tarjetas de estado.",
    hintEn: "/admin dashboard visible with status cards.",
    duration: 5000,
    run: async ({ page }) => {
      await page.goto(`${BASE_URL}/admin`, { waitUntil: "domcontentloaded", timeout: 30_000 });
      await dismissOverlays(page);
      await page.waitForSelector("h1:has-text('Panel de control')", { timeout: 15_000 });
    },
  },
  {
    kind: "act",
    labelEs: "Entrá a Generar y escribí un tema para tu post.",
    labelEn: "Go to Generate and write a topic for your post.",
    hintEs: "Página /admin/generate con el tema escrito en el campo.",
    hintEn: "/admin/generate page with the topic typed in the field.",
    duration: 4000,
    run: async ({ page }) => {
      await page.goto(`${BASE_URL}/admin/generate`, { waitUntil: "domcontentloaded", timeout: 30_000 });
      await dismissOverlays(page);
      await page.waitForSelector("#topic-input", { timeout: 15_000 });
      await typeSlow(page.locator("#topic-input"), "5 mitos sobre fibra óptica en empresas");
      await page.waitForTimeout(500);
    },
  },
  {
    kind: "act",
    labelEs: "Pulsá Generar y esperá: la IA crea el contenido. Después guardalo como borrador.",
    labelEn: "Click Generate and wait: the AI writes the content. Then save it as a draft.",
    hintEs: "Página del job con resultado y botón Guardar como borrador, luego /admin/review.",
    hintEn: "Job page with the result and the Save as draft button, then /admin/review.",
    duration: 6000,
    run: async ({ page }) => {
      // External test suites that import ./index trigger a startup recovery
      // that kills any running generation job. Retry instead of failing the
      // whole recording because of that interference.
      const MAX_ATTEMPTS = 4;
      let lastError = "";
      for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
        try {
          await generateAndSave(page, attempt);
          return;
        } catch (err) {
          lastError = err instanceof Error ? err.message : String(err);
          const transient = /reinició|sin mensaje|timed out/i.test(lastError);
          console.warn(`[quick-start] generation attempt ${attempt} failed: ${lastError}`);
          if (!transient || attempt === MAX_ATTEMPTS) throw err;
        }
      }
      throw new Error(`Generation failed after ${MAX_ATTEMPTS} attempts. Last error: ${lastError}`);
    },
  },
  {
    kind: "act",
    labelEs: "Abrí el primer borrador para revisarlo.",
    labelEn: "Open the first draft to review it.",
    hintEs: "Detalle del primer borrador visible.",
    hintEn: "First draft detail visible.",
    duration: 5000,
    run: async ({ page }) => {
      await dismissOverlays(page);
      const first = page.locator("a[href*='/admin/review/']").first();
      await first.click({ timeout: 15_000 });
      await page.waitForSelector(".view, article, main", { timeout: 15_000 });
    },
  },
  {
    kind: "act",
    labelEs: "Si te convence, aprobalo para publicar.",
    labelEn: "If you like it, approve it for publishing.",
    hintEs: "Click en Aprobar aceptando el diálogo de confirmación.",
    hintEn: "Click on Approve accepting the confirmation dialog.",
    duration: 4000,
    run: async ({ page }) => {
      await dismissOverlays(page);
      const id = page.url().match(/\/admin\/review\/(\d+)/)?.[1];
      if (!id) throw new Error("Could not parse draft id from URL.");
      approvedDraftId = id;
      page.once("dialog", (d) => d.accept());
      await page.click(`form[action='/admin/review/${id}/approve-admin'] button`);
      await page.waitForLoadState("domcontentloaded", { timeout: 30_000 });
      await dismissOverlays(page);
    },
  },
  {
    kind: "act",
    labelEs: "Agendalo: elegí fecha, hora y la cuenta de Bluesky, y confirmá.",
    labelEn: "Schedule it: pick date, time and the Bluesky account, and confirm.",
    hintEs: "Formulario de publicación con agenda visible y mensaje de éxito.",
    hintEn: "Publish form with scheduling visible and success message.",
    duration: 5000,
    run: async ({ page }) => {
      await dismissOverlays(page);
      // approve-admin redirige a /admin/review (lista); volvemos al detalle del draft.
      if (!approvedDraftId) throw new Error("approvedDraftId not set by previous step.");
      await page.goto(`${BASE_URL}/admin/review/${approvedDraftId}`, { waitUntil: "domcontentloaded", timeout: 30_000 });
      await dismissOverlays(page);
      const when = new Date(Date.now() + 3 * 86_400_000);
      const dateStr = when.toISOString().slice(0, 10);
      await page.locator("input[name='publish_when'][value='schedule']").check({ timeout: 15_000 });
      // Refuerzo determinístico: mostrar los campos de agenda aunque el onchange
      // no dispare con eventos sintéticos de Playwright (mismo efecto que el radio).
      await page.evaluate(() => {
        const el = document.getElementById("schedule-fields");
        if (el) el.style.display = "block";
      });
      await page.fill("input[name='scheduled_date']", dateStr);
      await page.fill("input[name='scheduled_time']", "18:00");
      const bsky = page.locator("#publish-form input[name^='bluesky_account_']").first();
      const anyDest = page.locator("#publish-form input[type=checkbox][name^='website_'], #publish-form input[type=checkbox][name^='twitter_account_'], #publish-form input[type=checkbox][name^='facebook_account_']").first();
      const dest = (await bsky.count()) > 0 ? bsky : anyDest;
      if (await dest.isVisible({ timeout: 2000 }).catch(() => false)) await dest.check();
      console.log(`  [debug] dest checked: ${await dest.isChecked().catch(() => "err")}, url antes del submit: ${page.url()}`);
      await page.click("#publish-btn");
      try {
        await page.waitForSelector("text=Publicaciones agendadas correctamente", { timeout: 30_000 });
      } catch (e) {
        const snippet = (await page.evaluate(() => document.body.innerText).catch(() => "<sin body>")).replace(/\s+/g, " ").slice(0, 500);
        throw new Error(`paso 8: sin mensaje de éxito. url=${page.url()} body=${snippet}`);
      }
    },
  },
  {
    kind: "info",
    labelEs: "Listo: tu post quedó agendado. Lo podés ver en Publicaciones.",
    labelEn: "Done: your post is scheduled. You can see it in Publications.",
    hintEs: "Página /admin/publications mostrando la publicación agendada.",
    hintEn: "/admin/publications page showing the scheduled publication.",
    duration: 6000,
    run: async ({ page }) => {
      await page.goto(`${BASE_URL}/admin/publications`, { waitUntil: "domcontentloaded", timeout: 30_000 });
      await dismissOverlays(page);
      await page.waitForSelector("main", { timeout: 15_000 });
    },
  },
];

const CONNECT_SOCIAL_STEPS: Step[] = [
  {
    kind: "info",
    labelEs: "Para publicar en redes, primero conectá tu cuenta de Bluesky.",
    labelEn: "To publish to social networks, first connect your Bluesky account.",
    hintEs: "Pantalla de bienvenida con título del tutorial.",
    hintEn: "Welcome screen with tutorial title.",
    duration: 4000,
  },
  {
    kind: "act",
    labelEs: "Desde el menú, entrá en Comunidad.",
    labelEn: "From the menu, go to Community.",
    hintEs: "Menú lateral y página /admin/community con tarjeta de Bluesky.",
    hintEn: "Side menu and /admin/community page with Bluesky card.",
    duration: 4000,
    run: async ({ page }) => {
      await page.goto(`${BASE_URL}/admin/community`, { waitUntil: "domcontentloaded", timeout: 30_000 });
      await dismissOverlays(page);
      await page.waitForSelector("a[href='/admin/bluesky/connect']", { timeout: 15_000 });
    },
  },
  {
    kind: "act",
    labelEs: "Pulsá Conectar en la tarjeta de Bluesky.",
    labelEn: "Click Connect on the Bluesky card.",
    hintEs: "Página /admin/bluesky/connect con formulario visible.",
    hintEn: "/admin/bluesky/connect page with the form visible.",
    duration: 4000,
    run: async ({ page }) => {
      await page.goto(`${BASE_URL}/admin/bluesky/connect`, { waitUntil: "domcontentloaded", timeout: 30_000 });
      await dismissOverlays(page);
      await page.waitForSelector("form", { timeout: 15_000 });
    },
  },
  {
    kind: "act",
    labelEs: "Pegá tu handle y tu App Password. Ojo: nunca uses tu contraseña de Bluesky.",
    labelEn: "Paste your handle and App Password. Note: never use your Bluesky password.",
    hintEs: "Campos handle y app password completados (sin enviar).",
    hintEn: "Handle and app password fields filled (not submitted).",
    duration: 5000,
    run: async ({ page }) => {
      await typeSlow(page.locator("input[name='handle'], input#handle").first(), DEMO_BSKY_HANDLE);
      await typeSlow(page.locator("input[name='app_password'], input#app_password, input[type='password']").first(), "demo-app-password-1234");
      await page.waitForTimeout(800);
    },
  },
  {
    kind: "info",
    labelEs: "Guardá y listo: tu cuenta queda conectada para agendar publicaciones.",
    labelEn: "Save and done: your account is connected to schedule publications.",
    hintEs: "Volver a /admin/community mostrando la cuenta conectada (demo).",
    hintEn: "Back to /admin/community showing the connected (demo) account.",
    duration: 5000,
    run: async ({ page }) => {
      await page.goto(`${BASE_URL}/admin/community`, { waitUntil: "domcontentloaded", timeout: 30_000 });
      await dismissOverlays(page);
      await page.waitForSelector("a[href='/admin/bluesky/connect']", { timeout: 15_000 });
    },
  },
];

const FLOWS: Record<string, { title: string; description: string; steps: Step[] }> = {
  "quick-start": { title: "Publicá tu primer post con Reteia", description: "Login → generate → review → approve → schedule → publications.", steps: QUICK_START_STEPS },
  "connect-social": { title: "Conectá tu cuenta de Bluesky", description: "Community → Bluesky connect form (never submitted).", steps: CONNECT_SOCIAL_STEPS },
};

// ---------------------------------------------------------------------------
// Pending-file helpers
// ---------------------------------------------------------------------------

function buildPendingVideosTable(results: Record<string, { ok: boolean; error?: string }>): string {
  const now = new Date().toISOString().slice(0, 10);
  const lines = ["## Videos pendientes", "", "Last attempt: " + now, "", "| Flow | Status | Error |", "| --- | --- | --- |"];
  for (const [flow, r] of Object.entries(results)) {
    lines.push(`| ${flow} | ${r.ok ? "✅ recorded" : "⏳ pending"} | ${r.error ?? "-"} |`);
  }
  lines.push("");
  return lines.join("\n");
}

async function updatePendingFile(results: Record<string, { ok: boolean; error?: string }>) {
  const section = buildPendingVideosTable(results);
  let text = pendingVideosRaw;
  if (text.includes("## Videos pendientes")) {
    text = text.replace(/## Videos pendientes[\s\S]*?(?=\n## |\s*$)/, section.trimEnd() + "\n");
  } else {
    text = text.trimEnd() + "\n\n" + section;
  }
  await writeFile(PENDING_PATH, text, "utf8");
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

async function run() {
  const requested = process.argv.slice(2).filter((a) => !a.startsWith("-"));
  let flowIds = requested.length ? requested.filter((r) => r in FLOWS) : Object.keys(FLOWS);
  if (SMOKE) {
    // Smoke validates the whole pipeline on the shortest flow, whatever was requested.
    flowIds = flowIds.includes("quick-start") ? ["quick-start"] : [Object.keys(FLOWS)[0]];
    console.log(`Smoke mode: single shortened flow "${flowIds[0]}".`);
  }
  if (!flowIds.length) {
    console.error(`Unknown flow. Available: ${Object.keys(FLOWS).join(", ")}`);
    process.exit(1);
  }

  // Health checks
  const health = await fetch(`${BASE_URL}/health`).then((r) => r.json()).catch(() => null);
  if (!health) throw new Error(`Panel not reachable at ${BASE_URL}`);
  console.log(`Panel reachable. Recording flows: ${flowIds.join(", ")}`);

  if (PROBE_ONLY) {
    console.log("Probe mode: checks passed, exiting before recording.");
    return;
  }

  const { pw, browser, browserName } = await getBrowser();
  const context = await browser.newContext({ viewport: { width: 1920, height: 1080 }, recordVideo: { dir: "/tmp/reteia-videos", size: { width: 1920, height: 1080 } } });
  const page = await context.newPage();

  let demoAccountId = 0;
  if (flowIds.includes("connect-social") || flowIds.includes("quick-start")) {
    demoAccountId = insertDemoAccount();
    console.log(`Inserted demo Bluesky account id=${demoAccountId}`);
  }

  const results: Record<string, { ok: boolean; error?: string }> = {};
  let mp4Paths: Record<string, string> = {};
  const maxDraftIdBefore = maxDraftId();

  try {
    const { cookies } = await loginViaFetch();
    await context.addCookies(cookies.map((c) => ({ ...c, domain: "127.0.0.1", path: "/" })));
    console.log("Session cookie injected (login via fetch).");

    const startAll = Date.now();
    for (const flowId of flowIds) {
      const flow = FLOWS[flowId];
      let lastError = "";
      for (let attempt = 1; attempt <= 2; attempt++) {
        const ctx: Ctx = { page, browser, context, browserName, stepTrace: [] };
        const t0 = Date.now();
        try {
          console.log(`\n=== Flow "${flowId}" attempt ${attempt} ===`);
          let prev = t0;
          for (let i = 0; i < flow.steps.length; i++) {
            const step = flow.steps[i];
            console.log(`  step ${i + 1}/${flow.steps.length} [${step.kind}] ${step.labelEs}`);
            const runStart = Date.now();
            if (step.run) await step.run(ctx);
            const elapsed = Date.now() - runStart;
            const target = Math.max(MIN_STEP_PAUSE_MS, Math.round((step.duration ?? 3000) * STEP_PAUSE_SCALE));
            if (elapsed < target) await page.waitForTimeout(target - elapsed);
            const now = Date.now();
            ctx.stepTrace.push({ labelEs: step.labelEs, labelEn: step.labelEn, startMs: prev - t0, endMs: now - t0 });
            prev = now;
            if (Date.now() - startAll > MAX_RUN_SECONDS * 1000) throw new Error(`Global timeout (${MAX_RUN_SECONDS}s) exceeded.`);
          }
          results[flowId] = { ok: true };
          await persistFlow(flowId, flow, ctx.stepTrace, mp4Paths);
          break;
        } catch (e) {
          lastError = e instanceof Error ? e.message : String(e);
          console.error(`  attempt ${attempt} failed: ${lastError}`);
          results[flowId] = { ok: false, error: lastError };
        }
      }
    }
  } finally {
    await context.close().catch(() => {});
    await browser.close().catch(() => {});
    if (!KEEP_DEMO_DATA && (demoAccountId || maxDraftIdBefore !== undefined)) {
      cleanupDemoData(maxDraftIdBefore);
      console.log("Demo data cleaned up.");
    }
  }

  await updatePendingFile(results);

  const failed = Object.entries(results).filter(([, r]) => !r.ok);
  if (failed.length) {
    console.error(`\nFailed flows: ${failed.map(([f]) => f).join(", ")}`);
    process.exit(1);
  }
  console.log("\nAll flows recorded.");
}

async function persistFlow(flowId: string, flow: { title: string; description: string; steps: Step[] }, stepTrace: StepTraceEntry[], mp4Paths: Record<string, string>) {
  const video = (await readdir("/tmp/reteia-videos")).filter((f) => f.endsWith(".webm")).sort();
  if (!video.length) throw new Error("No recorded webm found in /tmp/reteia-videos");
  const webmPath = path.join("/tmp/reteia-videos", video[video.length - 1]);
  await mkdir(VIDEOS_DIR, { recursive: true });
  const mp4Path = path.join(VIDEOS_DIR, `${flowId}.mp4`);
  await transcodeToMp4(webmPath, mp4Path);
  rm(webmPath).catch(() => {});

  const duration = await probeDurationSeconds(mp4Path);
  if (!(duration > 5)) throw new Error(`Video too short (${duration}s).`);
  mp4Paths[flowId] = mp4Path;

  const narration = await generateNarration(
    flow.steps.map((s) => ({ labelEs: s.labelEs, labelEn: s.labelEn })),
    flow.title,
  );

  const stats = await Bun.file(mp4Path).stat();
  await finalizeFlow({
    videosDir: VIDEOS_DIR,
    flowId,
    title: flow.title,
    description: flow.description,
    videoFileName: `${flowId}.mp4`,
    videoSizeBytes: stats.size,
    durationSeconds: duration,
    stepTrace,
    narration,
    mode: SMOKE ? "smoke" : "full",
  });
  console.log(`  ${flowId}: ${mp4Path} (${(stats.size / 1024 / 1024).toFixed(1)} MB, ${duration.toFixed(1)}s)`);
}

run().catch((err) => {
  const msg = err instanceof Error ? err.message : String(err);
  console.error(`\n❌ No se pudieron grabar los tutoriales: ${msg}`);
  console.error("Cómo arreglarlo: verificá que el panel esté corriendo (bun run dev), que ffmpeg esté instalado (scripts/check-ffmpeg.sh), que Chromium esté disponible para Playwright y que las credenciales PANEL_ADMIN_USER/PASSWORD/TOTP sean válidas.");
  process.exit(1);
});
