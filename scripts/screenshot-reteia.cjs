const { chromium } = require('playwright');

(async () => {
  const url = process.argv[2] || 'https://comway.com.ar/reteia/';
  const out = process.argv[3] || '/tmp/reteia-mobile-current.png';
  const browser = await chromium.launch();
  const context = await browser.newContext({
    viewport: { width: 375, height: 812 },
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 16_0 like Mac OS X) AppleWebKit/605.1.15'
  });
  const page = await context.newPage();
  await page.goto(url, { waitUntil: 'networkidle' });
  await page.screenshot({ path: out, fullPage: true });
  await browser.close();
  console.log('Screenshot saved to', out);
})();
