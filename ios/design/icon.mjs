// node ios/design/icon.mjs: draws icon.svg into the app's asset catalog, and again in deeper blues for dark Home Screens.
import { readFileSync } from 'node:fs';
import { chromium } from '@playwright/test';
const at = f => new URL(f, import.meta.url).pathname;
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1024, height: 1024 } });
await page.setContent(`<style>body{margin:0}svg{display:block}</style>${readFileSync(at('icon.svg'), 'utf8')}`);
await page.screenshot({ path: at('../Soma/Assets.xcassets/AppIcon.appiconset/icon.png') });
await page.addStyleTag({ content: '.front{fill:#2A43AE}.spine{fill:#1D2F80}' });
await page.screenshot({ path: at('../Soma/Assets.xcassets/AppIcon.appiconset/icon-dark.png') });
await browser.close();
