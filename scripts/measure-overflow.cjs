const { chromium } = require('playwright');

(async () => {
  const url = process.argv[2] || 'https://comway.com.ar/reteia/';
  const browser = await chromium.launch();
  const context = await browser.newContext({
    viewport: { width: 375, height: 812 },
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 16_0 like Mac OS X) AppleWebKit/605.1.15'
  });
  const page = await context.newPage();
  await page.goto(url, { waitUntil: 'networkidle' });
  
  const metrics = await page.evaluate(() => {
    const body = document.body;
    const html = document.documentElement;
    return {
      bodyWidth: body.scrollWidth,
      htmlWidth: html.scrollWidth,
      windowWidth: window.innerWidth,
      docWidth: document.documentElement.scrollWidth,
      overflowing: Array.from(body.querySelectorAll('*'))
        .map(el => ({ tag: el.tagName, class: el.className, width: el.scrollWidth, rect: el.getBoundingClientRect().width }))
        .filter(el => el.width > 375)
        .sort((a, b) => b.width - a.width)
        .slice(0, 20)
    };
  });
  
  console.log(JSON.stringify(metrics, null, 2));
  await browser.close();
})();
