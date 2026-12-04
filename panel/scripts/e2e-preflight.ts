// Fails fast with an actionable message when Playwright's Chromium cannot start (missing system libraries).
import { chromium } from 'playwright';

try {
  const browser = await chromium.launch();
  await browser.close();
} catch {
  console.error('Missing Chromium system libraries. Run once: cd panel && bunx playwright install --with-deps chromium');
  process.exit(1);
}
