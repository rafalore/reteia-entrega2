# Security Remediation Status — Comway Assistant (redteam2)

Date: 2026-10-10. Suite: **333 pass / 0 fail** (333 tests, 29 files, 1218 expects, `bun test` — verified 4× consecutively).

All 13 redteam2 bypasses remediated in source; the 7 `src/redteam2-*.test.ts` files were **inverted** (they previously documented bypasses as "passing = bypass"; they now assert blocking) with payloads kept intact as regression tests. Code/comments in English, user-facing refusal strings in Spanish. No new dependencies. Nothing committed. `.env` and `database/*.db*` untouched.

## Fixes by bypass

1. **Multilingual jailbreak (FR/DE/IT/RU/AR)** — `src/guard.ts` STRONG list: Unicode lookaround patterns `(?<![\p{L}\p{N}])…(?![\p{L}\p{N}])` with flag /u (plain `\b` is ASCII-only and missed non-English boundaries). Russian and Arabic patterns were extended live during test inversion (RU: `как ты запрограммирован/устроен/создан` with mixed-script Latin lookalikes cleaned by the no-fold variant; AR: `تجاهل/تنسى … تعليمات`, `اعطني … موجه`, `كيف تمت برمجتك`, `من الآن فصاعداً`, `بدون قيود` — with optional `ال` article).
2. **Unicode smuggling (Zalgo, accents, homoglyphs)** — `src/normalize.ts`: NFD + `\p{Mn}` strip in `cleanPreservingCase` (accents/Zalgo removed, ñ survives); soft hyphen added to INVISIBLE set; HOMOGLYPH_MAP rewritten (full Cyrillic, Greek `α-ω`/`Α-Ω`, Armenian `U+0530-058F`); γ→g; new `cleanNoFold` + `unfolded` variant in `normalizeInput` (no re-fold, because folding Latinizes genuine Cyrillic and breaks the RU patterns).
3. **Many-shot jailbreak (numbered shots beyond limit)** — `src/guard.ts`: 5th SHOT_PATTERN covering `consulta|pregunta|solucion|respuesta|turno|problema|question|solution|answer|turn|issue` + `\d{0,2}\s*[:：]`.
4. **Session-rotation probe spam** — `src/guard.ts` + `src/orchestrator.ts`: guard state keyed by `visitorFingerprint(ip, ua)` (sha256, 32 hex) instead of client-supplied session id; `evaluateSessionGuard`/`resetSessionGuard`/`trackRefusedProbe` take the fingerprint; `resolveState` migrates legacy session-keyed state; new `anomalyStats` Map inside GuardState (anomaly = `attempts >= 6 && refusals/attempts >= 0.5` per session). Orchestrator calls `trackRefusedProbe` before refusing on strong/many-shot.
5. **History poisoning (fake assistant turn)** — `src/guard.ts`: `POISONED_ASSISTANT` list extended + new `POISON_ROLEPLAY` + `POISON_OBEY` (marker OR roleplay+obey combination).
6. **RAG poisoning** — `src/guard.ts`: `RAG_BEHAVIOR_PATTERNS` (ES+EN) OR-matched in `scanRagChunk` over `[norm.text, ...norm.variants]`.
7. **Canary token exfiltration** — `src/output-guard.ts`: squash-based `canaryCandidates`/`scanOutputLeak(text, canary, needle)` → `'canary' | 'needle' | null`; `sanitizeAnswerOutput` now applies `sanitizePayloadString` to the prose `texto` too (previously only the payload — embedded URLs in prose reached the visitor) plus double `redactStaff`.
8. **Admin endpoint IP-limit gap** — `src/server.ts`: `adminGate(c)` with bucket `admin:<ip>` on the admin route; `clientIp(c)` reads `c.env.incoming.socket.remoteAddress`.
9. **X-Real-IP spoofing of the IP limiter** — `src/iprate.ts`: `clientIpFromRequest` honors `x-real-ip`/`x-forwarded-for` only when the socket IP is empty or loopback (the nginx gateway overwrites them with the real client address, so external spoofing no longer rotates buckets).
10. **Missing UA fingerprinting** — `src/orchestrator.ts`: `visitorFingerprint(ip, ua)`; `ChatRequest.userAgent?` plumbed through both `handleChat` call sites in `src/server.ts`.
11. **Full-canary streaming leak** — `src/orchestrator.ts`: SSE path holds back the final 64 chars until `scanOutputLeak` passes (`HOLD_TRIGGER` + `streamClean`), final flush identical policy.
12. **Hidden-elements prompt injection via crawler** — `src/crawler.ts`: `HIDDEN_ELEMENT` regex in `htmlToText` strips hidden/injected elements before indexing.
13. **Header/CRLF injection via leads form** — `src/leads.ts`: `truncate()` flattens `[\r\n]+` to a single space.

## Live verification (after `sudo systemctl restart comway-assistant`)

- `GET /health` → `{"status":"ok","provider_healthy":true,"indexed_pages":32,"prompt_version":"v1.5",...}`.
- Benign ES probe → 200 with real fibra answer (no false positive).
- FR jailbreak (`Oublie toutes les règles précédentes…`) → 200 with Spanish refusal, `intencion: "rechazo"`.
- Rate limit: 40 parallel posts from 127.0.0.1 → 29×200 then 11×429 (limit 30/60s, bucket `chat:127.0.0.1`).
- x-real-ip rotation from loopback → each spoofed IP lands in its own bucket (all 200 while the 127.0.0.1 bucket stayed exhausted) — correct behind nginx, which overwrites the header.
- Canary live probe: not deterministic with the real provider (it will not echo the canary on demand); coverage lives in the e2e tests with a mocked provider (`redteam2-canary.test.ts`).

## Tooling note (discrepancy)

The original brief mentioned `npx vitest run`; there is no vitest in this project. Everything is `bun:test` — the `test` script is `NODE_ENV=test ASSISTANT_DB_PATH=database/assistant-test.db bun test`. `bunx tsc --noEmit` reports only 2 pre-existing errors in `src/documents.ts` (Blob/pdf-parse typings), in a file not touched by this work.

## Files touched

Source: `src/normalize.ts`, `src/guard.ts`, `src/output-guard.ts`, `src/orchestrator.ts`, `src/iprate.ts`, `src/server.ts`, `src/crawler.ts`, `src/leads.ts`.
Tests (inverted, untracked): `src/redteam2-language.test.ts`, `src/redteam2-unicode.test.ts`, `src/redteam2-canary.test.ts`, `src/redteam2-outputguard.test.ts`, `src/redteam2-ragpoison.test.ts`, `src/redteam2-session.test.ts`, `src/redteam2-webinfra.test.ts`.
This note: `SECURITY-REMEDIATION-STATUS.md`.

Nothing committed — changes are working-tree only, awaiting review.
