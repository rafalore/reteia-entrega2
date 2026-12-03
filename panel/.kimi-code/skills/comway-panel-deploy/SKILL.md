---
name: comway-panel-deploy
description: Safe website build and deploy procedure from the panel
type: prompt
whenToUse: When the user asks to deploy the website to GoDaddy or verify the build
arguments:
  - target
---

Manual and safe deploy for the AI panel at `/home/claude/comway-FINAL/panel`.

Hard rules:
- **NEVER** auto-deploy without explicit user confirmation.
- **NEVER** do git push/reset/rebase without confirmation.
- The panel may build the site, but deploy to GoDaddy must be initiated by a human.

Procedure:
1. Verify `bun run build` of the Astro site has no errors.
2. Run `bun test` and `bun run scripts/e2e-test.ts` if changes were made.
3. If the user confirms, execute `runDeploy()` in `src/deploy.ts` for chosen targets:
   - `comway.com.ar` → `public_html/`
   - `comway.com.py` → `public_html/comway.com.py/`
4. Log the deploy result.
5. Do not publish real social media posts without confirmation.

Target: $target
