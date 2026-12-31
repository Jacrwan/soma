// node ios/design/icon.mjs: draws icon.svg into the app's asset catalog: the website's icon, the same on light and dark Home Screens.
import { readFileSync } from 'node:fs';
import { chromium } from '@playwright/test';
const at = f => new URL(f, import.meta.url).pathname;
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1024, height: 1024 } });
await page.setContent(`<style>body{margin:0}svg{display:block}</style>${readFileSync(at('icon.svg'), 'utf8')}`);
await page.screenshot({ path: at('../Soma/Assets.xcassets/AppIcon.appiconset/icon.png') });
await browser.close();
