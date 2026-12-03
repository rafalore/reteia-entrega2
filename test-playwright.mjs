import { chromium } from '@playwright/test';
const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
const page = await browser.newPage();
await page.goto('https://comway.com.ar/reteia/');
console.log('title:', await page.title());
await browser.close();
