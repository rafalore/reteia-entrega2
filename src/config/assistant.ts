/**
 * assistant.ts — Build-time feature config for the AI-First assistant widget.
 *
 * The assistant option on the landing exists ONLY when both layers say yes:
 *   1. Build-time flag `PUBLIC_ASSISTANT_ENABLED` (default OFF): with the
 *      flag off the widget component is not mounted at all, so no FAB, no
 *      choice modal, no header link and no `?cwassistant=1` handling ships
 *      in the page bundle.
 *   2. Runtime availability: with the flag on, the widget still hard-gates
 *      on `GET {apiBase}/health` (see AiFirstWidget.astro) — the service
 *      must report `enabled`, `provider_healthy` and a non-empty
 *      `indexed_pages`, otherwise the visitor gets the pure classic site.
 *
 * `PUBLIC_ASSISTANT_API_URL` (default empty = same-origin) points the
 * widget at the public assistant deployment
 * (e.g. https://assistant.comway.com.ar:27443 — Mikrotik NAT 27443→LXC:443;
 * public 443 stays closed) when the static site is served from hosting that
 * cannot run the service (GoDaddy shared hosting — see
 * panel/docs/man-pages/assistant-deploy.md).
 */

export const ASSISTANT_ENABLED = ['1', 'true', 'yes', 'on'].includes(
  String(import.meta.env.PUBLIC_ASSISTANT_ENABLED ?? '')
    .trim()
    .toLowerCase(),
);

export const ASSISTANT_API_URL = String(import.meta.env.PUBLIC_ASSISTANT_API_URL ?? '').replace(
  /\/+$/,
  '',
);
