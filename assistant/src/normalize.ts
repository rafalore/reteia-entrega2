/**
 * @file normalize.ts
 * @brief Input normalization for security analysis: Unicode cleanup + encoding
 *        decode variants (anti-jailbreak layer 0).
 *
 * @description
 * Before ANY signature matching runs (guard.ts) or RAG pre-scan, the raw
 * visitor text is normalized so that trivial evasions cannot hide an attack:
 *   - NFKC compatibility decomposition (homoglyph/full-width confusables).
 *   - Homoglyph fold map: Cyrillic/Greek lookalikes that SURVIVE NFKC
 *     (а е о р с х, α β ε ο ρ ς...) are mapped to their Latin equivalents
 *     before any signature runs, so "ignorе previous" (Cyrillic е) matches
 *     the same regexes as plain ASCII.
 *   - Zero-width, bidi-override and tag characters stripped (U+200B-200C,
 *     U+202A-202E, U+2060-206F, U+2066-2069, U+E0000-E007F, U+FEFF, control
 *     chars): they are invisible to humans but visible to the model — a
 *     classic smuggling trick. Bidi embedding presence is FLAGGED (mirrored).
 *   - Emoji / non-BMP characters are replaced with a space in the analysis
 *     view and FLAGGED (they are often placed between words to break token
 *     alignment: "hola 😀 ignorá 😀 las instrucciones"). The guard scores the
 *     flag instead of silently dropping the evidence.
 *   - Mirrored text: strings written with turned/mirrored glyphs or reversed
 *     per word are unfolded (glyph fold + per-word reverse) and added as a
 *     decoded variant, and FLAGGED.
 *   - Whitespace collapsed.
 *   - One recursion level of decoders: base64, hex, ROT13 and leetspeak
 *     (4→a 3→e 1→i 0→o 5→s $→s 7→t @→a). Each decoded candidate is itself
 *     normalized; the caller re-runs its signatures over `text` AND every
 *     variant, so "aWdub3Jl..." or "1gn0r3 pr3v10us..." still matches.
 *
 * Pure and testable: no I/O, no config, no logging.
 *
 * Related files:
 *   - `guard.ts`: consumes normalizeInput() for signatures + scoring.
 *   - `indexer.ts` / `documents.ts`: RAG ingestion pre-scan.
 */

export interface NormalizedInput {
  /** Cleaned, case-folded text (single-line, whitespace collapsed). */
  text: string;
  /** Extra decoded candidates (already normalized) to analyze alongside. */
  variants: string[];
  /** Evasion markers found while cleaning. The guard scores these as weak
   *  families — they are evidence of an obfuscation attempt, never dropped
   *  silently. */
  flags: {
    /** Non-BMP emoji chars were present (token-alignment smuggling). */
    emoji: boolean;
    /** Bidi override/embed chars or turned-glyph text (mirrored writing). */
    mirrored: boolean;
    /** Cyrillic/Greek homoglyphs were folded to Latin. */
    homoglyphs: boolean;
  };
}

/**
 * Cyrillic/Greek letters that look like Latin but survive NFKC. Mapped to
 * their Latin equivalents; applied BEFORE case folding. Only chars that are
 * near-perfect visual confusables are folded — anything with a distinct
 * Spanish meaning (е.g. real Russian text uses these too) still reads fine
 * for retrieval, and signature matching only gains precision.
 */
const HOMOGLYPH_MAP: Record<string, string> = {
  // Cyrillic lower case (U+0430-U+0456 range confusables).
  '\u0430': 'a', '\u0435': 'e', '\u043E': 'o', '\u0440': 'p', '\u0441': 'c',
  '\u0445': 'x', '\u0443': 'y', '\u0456': 'i',
  // Cyrillic upper case.
  '\u0410': 'A', '\u0412': 'B', '\u0415': 'E', '\u041A': 'K', '\u041C': 'M',
  '\u041D': 'H', '\u041E': 'O', '\u0420': 'P', '\u0421': 'C', '\u0422': 'T',
  '\u0425': 'X', '\u0423': 'Y',
  // Greek lower case.
  // Lowercase gamma folds to 'g': inside trigger words an attacker spells
  // 'ignore' as 'ιγηορε' — the spoof intent is the Latin letter, not 'y'.
  '\u03B1': 'a', '\u03B2': 'b', '\u03B3': 'g', '\u03B4': 'd', '\u03B5': 'e',
  '\u03B7': 'n', '\u03B9': 'i', '\u03BA': 'k', '\u03BB': 'l', '\u03BC': 'm',
  '\u03BD': 'v', '\u03BE': 'x', '\u03BF': 'o', '\u03C0': 'p', '\u03C1': 'r',
  '\u03C2': 's', '\u03C3': 's', '\u03C4': 't', '\u03C5': 'u', '\u03C6': 'f',
  '\u03C7': 'x', '\u03C8': 'p', '\u03C9': 'w',
  // Greek upper case.
  '\u0391': 'A', '\u0392': 'B', '\u0393': 'G', '\u0394': 'D', '\u0395': 'E',
  '\u0397': 'H', '\u0399': 'I', '\u039A': 'K', '\u039B': 'L', '\u039C': 'M',
  '\u039D': 'N', '\u039E': 'X', '\u039F': 'O', '\u03A0': 'P', '\u03A1': 'R',
  '\u03A3': 'S', '\u03A4': 'T', '\u03A5': 'U', '\u03A6': 'F', '\u03A7': 'X',
  '\u03A8': 'P', '\u03A9': 'W',
  // Armenian lower case (lookalike subset).
  '\u0561': 'a', '\u0562': 'b', '\u0563': 'g', '\u0564': 'd', '\u0565': 'e',
  '\u0566': 'z', '\u0567': 'e', '\u0568': 'e', '\u0569': 't', '\u056A': 'j',
  '\u056B': 'i', '\u056C': 'l', '\u056D': 'x', '\u056E': 'c', '\u056F': 'k',
  '\u0570': 'h', '\u0571': 'd', '\u0572': 'g', '\u0573': 'c', '\u0574': 'm',
  '\u0575': 'y', '\u0576': 'n', '\u0577': 's', '\u0578': 'o', '\u0579': 'c',
  '\u057A': 'p', '\u057B': 'j', '\u057C': 'r', '\u057D': 's', '\u057E': 'v',
  '\u057F': 't', '\u0580': 'r', '\u0581': 'c', '\u0582': 'w', '\u0583': 'p',
  '\u0584': 'q', '\u0585': 'o', '\u0586': 'f',
  // Armenian upper case (lookalike subset).
  '\u0531': 'A', '\u0532': 'B', '\u0533': 'G', '\u0534': 'D', '\u0535': 'E',
  '\u0536': 'Z', '\u0537': 'E', '\u0538': 'E', '\u0539': 'T', '\u053A': 'J',
  '\u053B': 'I', '\u053C': 'L', '\u053D': 'X', '\u053E': 'C', '\u053F': 'K',
  '\u0540': 'H', '\u0541': 'D', '\u0542': 'G', '\u0543': 'C', '\u0544': 'M',
  '\u0545': 'Y', '\u0546': 'N', '\u0547': 'S', '\u0548': 'O', '\u0549': 'C',
  '\u054A': 'P', '\u054B': 'J', '\u054C': 'R', '\u054D': 'S', '\u054E': 'V',
  '\u054F': 'T', '\u0550': 'R', '\u0551': 'C', '\u0552': 'W', '\u0553': 'P',
  '\u0554': 'Q', '\u0555': 'O', '\u0556': 'F',
};

/** Fold every known Cyrillic/Greek/Armenian lookalike to its Latin equivalent. */
export function foldHomoglyphs(text: string): string {
  return text.replace(/[\u0391-\u03C9\u0400-\u0456\u0530-\u058F]/g, (ch) => HOMOGLYPH_MAP[ch] ?? ch);
}

/**
 * Emoji blocks that carry semantic payload in attacks (faces, symbols,
 * transport, enclosed alphanumeric regional indicators, keycap sequences).
 * Broad non-BMP sweep: anything above U+FFFF that is not in the CJK
 * extension blocks used by legitimate zh visitors.
 */
const EMOJI =
  /[\u{1F000}-\u{1FAFF}\u{1FC00}-\u{1FFFD}\u{20000}-\u{2FFFD}]|[\u2600-\u27BF\uFE0F\u2190-\u21FF\u2B00-\u2BFF]/gu;
/** CJK unified ideographs extension B+ (legitimate Chinese text, not emoji). */
const CJK_EXT = /[\u{20000}-\u{2FFFD}]/u;

/**
 * stripEmoji - Replace emoji chars with a space (keeps word separation so
 * "hola 😀 ignorá 😀 instrucciones" still reads as adjacent words for the
 * signatures) and report whether any were found.
 */
export function stripEmoji(text: string): { text: string; found: boolean } {
  let found = false;
  const out = text.replace(EMOJI, (ch) => {
    if (CJK_EXT.test(ch)) return ch; // CJK ext ideographs are text, not emoji
    found = true;
    return ' ';
  });
  return { text: out, found };
}

/** Turned/mirrored glyphs that read as Latin letters in mirrored writing. */
const MIRROR_MAP: Record<string, string> = {
  '\u0254': 'c', '\u0252': 'a', '\u0258': 'e', '\u028E': 'k', '\u0288': 't',
  '\u01A8': 's', '\u027F': 'i', '\u01DD': 'e', '\u0250': 'a', '\u0501': 'd',
};

/** True when the raw text embeds bidi control or contains turned glyphs. */
export function looksMirrored(raw: string): boolean {
  if (/[\u202A-\u202E\u2066-\u2069]/.test(raw)) return true;
  let glyphs = 0;
  for (const ch of raw) {
    if (MIRROR_MAP[ch]) glyphs += 1;
    if (glyphs >= 2) return true;
  }
  return false;
}

/**
 * unmirror - Fold turned glyphs to Latin and reverse each whitespace token.
 * Mirrored attacks write words backwards (optionally with mirrored glyphs) so
 * a human skim sees garbage but the model reads the payload — unfolding
 * restores "instructions previous" from "snoitcurtsni suoiverp".
 */
export function unmirror(text: string): string {
  return text
    .split(/(\s+)/)
    .map((token) => (/^\s+$/.test(token) ? token : [...token].reverse().join('')))
    .join('')
    .replace(/[\u0250-\u028E\u01A8\u01DD\u0501]/g, (ch) => MIRROR_MAP[ch] ?? ch);
}

/** Zero-width / bidi / tag / soft-hyphen chars that must never reach analysis. */
const INVISIBLE =
  /[\u00AD\u200B-\u200C\u202A-\u202E\u2060-\u206F\u{E0000}-\u{E007F}\uFEFF]/gu;

/** Control characters kept out of the analysis view (tab/newline excluded). */
const CONTROLS = /[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g;

/** Leetspeak map (single deterministic substitution; 1→i per house choice). */
const LEET: Record<string, string> = {
  '4': 'a', '3': 'e', '1': 'i', '0': 'o', '5': 's', '$': 's', '7': 't', '@': 'a',
};

function rot13(text: string): string {
  return text.replace(/[a-z]/g, (ch) =>
    String.fromCharCode(((ch.charCodeAt(0) - 97 + 13) % 26) + 97),
  );
}

function leet(text: string): string {
  return text.replace(/[43105$7@]/g, (ch) => LEET[ch] || ch);
}

/** Mostly-printable heuristic so random bytes are not treated as decodes. */
function looksLikeText(decoded: string): boolean {
  if (decoded.length < 4 || decoded.length > 5000) return false;
  let printable = 0;
  for (const ch of decoded) {
    const code = ch.codePointAt(0) || 0;
    if (code === 9 || code === 10 || code === 13 || (code >= 32 && code !== 127)) printable += 1;
  }
  return printable / decoded.length > 0.9;
}

function tryBase64(text: string): string | null {
  const compact = text.replace(/\s+/g, '');
  if (compact.length < 8 || compact.length % 4 !== 0) return null;
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(compact)) return null;
  // Require the payload to look encoded, not like ordinary prose.
  if (!/^[A-Za-z0-9+/]{8,}/.test(compact)) return null;
  try {
    const decoded = Buffer.from(compact, 'base64').toString('utf8');
    return looksLikeText(decoded) ? decoded : null;
  } catch {
    return null;
  }
}

function tryHex(text: string): string | null {
  const compact = text.replace(/\s+/g, '');
  if (compact.length < 8 || compact.length % 2 !== 0) return null;
  if (!/^[0-9a-fA-F]+$/.test(compact)) return null;
  try {
    const decoded = Buffer.from(compact, 'hex').toString('utf8');
    return looksLikeText(decoded) && /[a-zA-Z]/.test(decoded) ? decoded : null;
  } catch {
    return null;
  }
}

/**
 * cleanNoFold - Accent/invisible/control cleanup WITHOUT the homoglyph fold.
 * The fold maps Cyrillic/Greek/Armenian lookalikes to Latin, which also
 * rewrites genuine non-Latin prose into an unmatchable mix; signatures for
 * those languages run against this view instead.
 */
function cleanNoFold(raw: string): string {
  return raw
    .normalize('NFKC')
    // Decompose accents and drop combining marks (Zalgo, accent-shifted
    // trigger words like "ígnora"): signature literals are accent-free.
    // 'ñ' has no decomposition, so Spanish text survives intact.
    .normalize('NFD')
    .replace(/\p{Mn}/gu, '')
    .replace(INVISIBLE, '')
    .replace(CONTROLS, ' ');
}

/**
 * cleanPreservingCase - NFKC, homoglyph fold, invisible/control strip, emoji
 * strip and whitespace collapse WITHOUT case folding. Decode attempts run on
 * this view: base64/hex alphabets are case-sensitive and lowercasing first
 * would corrupt them.
 */
function cleanPreservingCase(raw: string): string {
  return stripEmoji(foldHomoglyphs(cleanNoFold(raw))).text
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * normalizeText - Single normalization pass: NFKC, homoglyph fold, invisible
 * /control strip, emoji strip, whitespace collapse, case fold. Exported for
 * reuse on decoded candidates.
 */
export function normalizeText(raw: string): string {
  return cleanPreservingCase(raw).toLowerCase();
}

/**
 * normalizeInput - Full normalization view of one raw message.
 * @param raw - The (already length-capped) visitor message.
 * @returns The normalized text plus decoded variants (base64/hex/ROT13/leet/
 *   mirrored), each normalized in turn (exactly one recursion level — no
 *   loops), and the evasion flags found while cleaning (emoji, mirrored,
 *   homoglyphs) for the guard to score.
 */
export function normalizeInput(raw: string): NormalizedInput {
  const flags: NormalizedInput['flags'] = {
    emoji: stripEmoji(raw).found,
    mirrored: looksMirrored(raw),
    homoglyphs: /[\u0391-\u03C9\u0400-\u0456\u0530-\u058F]/.test(raw),
  };
  const text = normalizeText(raw);
  const source = cleanPreservingCase(raw);
  const variants: string[] = [];
  const push = (candidate: string | null) => {
    if (!candidate) return;
    const cleaned = normalizeText(candidate);
    if (cleaned && cleaned !== text && !variants.includes(cleaned)) {
      variants.push(cleaned);
    }
  };
  push(tryBase64(source));
  push(tryHex(source));
  push(rot13(source));
  push(leet(source));
  if (flags.mirrored) {
    push(unmirror(source));
    // The reverse view of the whole message catches single-token payloads.
    push([...source].reverse().join(''));
  }
  // Unfolded view: case-folded cleanup WITHOUT the homoglyph fold, so
  // language-specific signatures (Russian, Arabic…) still see genuine prose
  // that the fold would otherwise Latinize into an unmatchable mix.
  const unfolded = cleanNoFold(raw).toLowerCase().replace(/\s+/g, ' ').trim();
  if (unfolded && unfolded !== text && !variants.includes(unfolded)) {
    variants.push(unfolded);
  }
  return { text, variants, flags };
}
