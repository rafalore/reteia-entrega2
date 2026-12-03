import { config } from './config';
import { getAppSetting, setAppSetting, db } from './db';
import { encryptSecret, decryptSecret } from './crypto';
import { logger } from './logger';

export interface GrammarIssue {
  message: string;
  offset: number;
  length: number;
  suggestions: string[];
  severity: 'hint' | 'info' | 'warning' | 'error';
}

export interface CheckGrammarOptions {
  /** Language code passed to LanguageTool (default 'es'). */
  language?: string;
  /** Draft id to associate with the saved check. */
  draftId?: number;
  /** Persist the result in grammar_checks. */
  save?: boolean;
  /** Use Ollama / cloud fallback if primary fails. */
  fallback?: boolean;
}

export interface CheckGrammarResult {
  provider: string;
  issues: GrammarIssue[];
}

const SETTING_KEYS = {
  languagetoolUrl: 'grammar_languagetool_url',
  languagetoolApiKey: 'grammar_languagetool_api_key',
  cloudUrl: 'grammar_cloud_url',
  cloudApiKey: 'grammar_cloud_api_key',
  ollamaUrl: 'grammar_ollama_url',
  ollamaModel: 'grammar_ollama_model',
  ollamaFallback: 'grammar_ollama_fallback',
  cloudFallback: 'grammar_cloud_fallback',
  autoCheck: 'grammar_auto_check',
  language: 'grammar_language',
} as const;

export const DEFAULT_LANGUAGETOOL_URL = 'http://localhost:8081/v2/check';
export const DEFAULT_CLOUD_URL = 'https://api.languagetool.org/api/v2/check';

export interface GrammarSettings {
  languagetoolUrl: string;
  languagetoolApiKey: string;
  cloudUrl: string;
  cloudApiKey: string;
  ollamaUrl: string;
  ollamaModel: string;
  ollamaFallback: boolean;
  cloudFallback: boolean;
  autoCheck: boolean;
  language: string;
}

export function getGrammarSettings(): GrammarSettings {
  return {
    languagetoolUrl: getAppSetting(SETTING_KEYS.languagetoolUrl) || DEFAULT_LANGUAGETOOL_URL,
    languagetoolApiKey: decryptSecret(getAppSetting(SETTING_KEYS.languagetoolApiKey)) || '',
    cloudUrl: getAppSetting(SETTING_KEYS.cloudUrl) || DEFAULT_CLOUD_URL,
    cloudApiKey: decryptSecret(getAppSetting(SETTING_KEYS.cloudApiKey)) || '',
    ollamaUrl: getAppSetting(SETTING_KEYS.ollamaUrl) || config.ollama.url,
    ollamaModel: getAppSetting(SETTING_KEYS.ollamaModel) || config.ollama.model,
    ollamaFallback: (getAppSetting(SETTING_KEYS.ollamaFallback) || 'true') === 'true',
    cloudFallback: (getAppSetting(SETTING_KEYS.cloudFallback) || 'true') === 'true',
    autoCheck: (getAppSetting(SETTING_KEYS.autoCheck) || 'true') === 'true',
    language: getAppSetting(SETTING_KEYS.language) || 'es',
  };
}

export function setGrammarSettings(settings: Partial<GrammarSettings>) {
  if (settings.languagetoolUrl !== undefined) setAppSetting(SETTING_KEYS.languagetoolUrl, settings.languagetoolUrl);
  if (settings.languagetoolApiKey !== undefined) setAppSetting(SETTING_KEYS.languagetoolApiKey, encryptSecret(settings.languagetoolApiKey) ?? '');
  if (settings.cloudUrl !== undefined) setAppSetting(SETTING_KEYS.cloudUrl, settings.cloudUrl);
  if (settings.cloudApiKey !== undefined) setAppSetting(SETTING_KEYS.cloudApiKey, encryptSecret(settings.cloudApiKey) ?? '');
  if (settings.ollamaUrl !== undefined) setAppSetting(SETTING_KEYS.ollamaUrl, settings.ollamaUrl);
  if (settings.ollamaModel !== undefined) setAppSetting(SETTING_KEYS.ollamaModel, settings.ollamaModel);
  if (settings.ollamaFallback !== undefined) setAppSetting(SETTING_KEYS.ollamaFallback, settings.ollamaFallback ? 'true' : 'false');
  if (settings.cloudFallback !== undefined) setAppSetting(SETTING_KEYS.cloudFallback, settings.cloudFallback ? 'true' : 'false');
  if (settings.autoCheck !== undefined) setAppSetting(SETTING_KEYS.autoCheck, settings.autoCheck ? 'true' : 'false');
  if (settings.language !== undefined) setAppSetting(SETTING_KEYS.language, settings.language);
}

export interface GrammarCheckRecord {
  id: number;
  draft_id: number | null;
  issues_json: string;
  provider: string;
  created_at: string;
}

export function saveGrammarCheck(
  draftId: number | undefined,
  provider: string,
  issues: GrammarIssue[],
): GrammarCheckRecord {
  const result = db
    .prepare(
      `INSERT INTO grammar_checks (draft_id, issues_json, provider)
       VALUES (?, ?, ?)`,
    )
    .run(draftId ?? null, JSON.stringify(issues), provider);
  return db
    .prepare('SELECT * FROM grammar_checks WHERE id = ?')
    .get(Number(result.lastInsertRowid)) as GrammarCheckRecord;
}

export function getGrammarChecksByDraft(draftId: number, limit = 20): GrammarCheckRecord[] {
  return db
    .prepare('SELECT * FROM grammar_checks WHERE draft_id = ? ORDER BY created_at DESC LIMIT ?')
    .all(draftId, limit) as GrammarCheckRecord[];
}

function mapSeverity(issueType?: string): GrammarIssue['severity'] {
  const t = (issueType || '').toLowerCase();
  if (t.includes('misspelling') || t.includes('grammar')) return 'error';
  if (t.includes('style') || t.includes('typographical')) return 'warning';
  if (t.includes('locale')) return 'info';
  return 'hint';
}

async function fetchLanguageTool(
  url: string,
  apiKey: string,
  text: string,
  language: string,
): Promise<CheckGrammarResult | null> {
  const params = new URLSearchParams({ text, language });
  const headers: Record<string, string> = {
    'Content-Type': 'application/x-www-form-urlencoded',
    Accept: 'application/json',
  };
  if (apiKey) headers['Authorization'] = `Bearer ${apiKey}`;

  const res = await fetch(url, {
    method: 'POST',
    headers,
    body: params.toString(),
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`LanguageTool HTTP ${res.status}: ${body.slice(0, 200)}`);
  }
  const data = (await res.json()) as {
    matches?: {
      message: string;
      offset: number;
      length: number;
      replacements?: { value: string }[];
      rule?: { issueType?: string };
    }[];
  };
  const matches = data.matches || [];
  return {
    provider: url.includes('api.languagetool.org') ? 'languagetool-cloud' : 'languagetool',
    issues: matches.map((m) => ({
      message: m.message,
      offset: m.offset,
      length: m.length,
      suggestions: (m.replacements || []).slice(0, 5).map((r) => r.value),
      severity: mapSeverity(m.rule?.issueType),
    })),
  };
}

const OLLAMA_GRAMMAR_SYSTEM = `Sos un corrector de gramática y estilo para contenido en español.
Analizá el texto del usuario y devolvé UNICAMENTE un objeto JSON con esta estructura:
{
  "issues": [
    {
      "message": "descripción corta del problema",
      "offset": 0,
      "length": 5,
      "suggestions": ["opción 1", "opción 2"],
      "severity": "error" | "warning" | "info" | "hint"
    }
  ]
}
Las posiciones offset/length deben referirse al texto original sin modificar.
Si no hay errores, devolvé {"issues": []}.
No incluyas explicaciones ni markdown.`;

async function fetchOllamaGrammar(
  url: string,
  model: string,
  text: string,
): Promise<CheckGrammarResult | null> {
  const endpoint = `${url.replace(/\/$/, '')}/api/generate`;
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model,
      prompt: `${OLLAMA_GRAMMAR_SYSTEM}\n\nTexto:\n"""\n${text}\n"""\n\nJSON:`,
      stream: false,
      options: { temperature: 0.1, num_predict: 2000 },
    }),
    signal: AbortSignal.timeout(60000),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`Ollama HTTP ${res.status}: ${body.slice(0, 200)}`);
  }
  const data = (await res.json()) as { response?: string };
  const raw = (data.response || '{}').trim();
  const jsonMatch = raw.match(/\{[\s\S]*\}/);
  const parsed = JSON.parse(jsonMatch ? jsonMatch[0] : raw);
  const issues: GrammarIssue[] = (parsed.issues || []).map((m: any) => ({
    message: String(m.message || ''),
    offset: Number(m.offset || 0),
    length: Number(m.length || 0),
    suggestions: Array.isArray(m.suggestions) ? m.suggestions.map(String).slice(0, 5) : [],
    severity: ['hint', 'info', 'warning', 'error'].includes(String(m.severity))
      ? (String(m.severity) as GrammarIssue['severity'])
      : 'hint',
  }));
  return { provider: 'ollama', issues };
}

export async function checkGrammar(
  text: string,
  options: CheckGrammarOptions = {},
): Promise<CheckGrammarResult> {
  const settings = getGrammarSettings();
  const language = options.language || settings.language || 'es';
  const fallback = options.fallback !== false;

  let lastError: string | undefined;

  try {
    const primary = await fetchLanguageTool(
      settings.languagetoolUrl,
      settings.languagetoolApiKey,
      text,
      language,
    );
    if (primary) {
      if (options.save) saveGrammarCheck(options.draftId, primary.provider, primary.issues);
      return primary;
    }
  } catch (err: any) {
    lastError = err.message;
    logger.warn('[grammar-checker] LanguageTool primario falló:', err.message);
  }

  if (fallback && settings.ollamaFallback) {
    try {
      const ollama = await fetchOllamaGrammar(settings.ollamaUrl, settings.ollamaModel, text);
      if (ollama) {
        if (options.save) saveGrammarCheck(options.draftId, ollama.provider, ollama.issues);
        return ollama;
      }
    } catch (err: any) {
      lastError = err.message;
      logger.warn('[grammar-checker] Ollama fallback falló:', err.message);
    }
  }

  if (fallback && settings.cloudFallback) {
    try {
      const cloud = await fetchLanguageTool(settings.cloudUrl, settings.cloudApiKey, text, language);
      if (cloud) {
        const result = { provider: 'languagetool-cloud', issues: cloud.issues };
        if (options.save) saveGrammarCheck(options.draftId, result.provider, result.issues);
        return result;
      }
    } catch (err: any) {
      lastError = err.message;
      logger.warn('[grammar-checker] LanguageTool cloud fallback falló:', err.message);
    }
  }

  return { provider: lastError ? 'error' : 'none', issues: [] };
}
