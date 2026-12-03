const { chromium } = require('playwright');

const viewports = [
  { name: 'mobile', width: 375, height: 812 },
  { name: 'tablet', width: 768, height: 1024 },
  { name: 'desktop', width: 1280, height: 800 },
];

(async () => {
  const url = process.argv[2] || 'https://comway.com.ar/reteia/';
  const browser = await chromium.launch();

  for (const vp of viewports) {
    const context = await browser.newContext({
      viewport: { width: vp.width, height: vp.height },
      userAgent: vp.name === 'mobile'
        ? 'Mozilla/5.0 (iPhone; CPU iPhone OS 16_0 like Mac OS X) AppleWebKit/605.1.15'
        : undefined,
    });
    const page = await context.newPage();
    await page.goto(url, { waitUntil: 'networkidle' });
    await page.screenshot({ path: `/tmp/reteia-${vp.name}.png`, fullPage: true });
    const size = await page.evaluate(() => ({
      width: document.documentElement.clientWidth,
      scrollWidth: document.documentElement.scrollWidth,
    }));
    console.log(`Screenshot ${vp.name} (${vp.width}x${vp.height}): /tmp/reteia-${vp.name}.png — rendered ${size.width}px, scroll ${size.scrollWidth}px`);
    await context.close();
  }

  // Mobile menu test
  const mobileContext = await browser.newContext({
    viewport: { width: 375, height: 812 },
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 16_0 like Mac OS X) AppleWebKit/605.1.15',
  });
  const page = await mobileContext.newPage();
  await page.goto(url, { waitUntil: 'networkidle' });
  const menuBtn = page.locator('[data-mobile-trigger]').first();
  try {
    await menuBtn.waitFor({ state: 'visible', timeout: 5000 });
    await menuBtn.click();
    await page.waitForTimeout(500);
    await page.screenshot({ path: '/tmp/reteia-mobile-menu.png' });
    console.log('Screenshot mobile menu: /tmp/reteia-mobile-menu.png');
  } catch (e) {
    console.log('Mobile menu test skipped:', e.message);
  }
  await mobileContext.close();

  await browser.close();
})();
