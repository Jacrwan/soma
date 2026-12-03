/**
 * Takes the landing page's pictures of Soma: not images, the app's own markup
 * and styles, from the demo (`npm run demo` first), so what a visitor scrolls
 * through is the real interface. Run again after the app's look changes:
 *   node scripts/landing-snap.mjs
 * Writes public/landing/desktop.json and mobile.json, read by
 * src/components/Landing/stage/. Hover rules are kept as `.is-hover`, which
 * the page's cursor sets; media queries are settled at capture.
 */
import { chromium } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';

const BASE = process.env.DEMO ?? 'http://localhost:5174';

function capture() {
  const root = document.getElementById('root');
  const vh = innerHeight, vw = innerWidth;
  const marked = [];
  for (const el of root.querySelectorAll('*')) {
    if (el.scrollTop > 1) { el.setAttribute('data-st', Math.round(el.scrollTop)); marked.push(el); }
    if (el instanceof HTMLInputElement) { if (el.type === 'checkbox') el.toggleAttribute('checked', el.checked); else el.setAttribute('value', el.value); }
    if (el instanceof HTMLTextAreaElement) el.textContent = el.value;
    if (el instanceof HTMLSelectElement) for (const o of el.options) o.toggleAttribute('selected', o.selected);
  }
  // Not part of the picture: the message button, live regions, popups' leftovers.
  const clone = root.cloneNode(true);
  clone.querySelectorAll('script,[class*=launcher],[aria-label="Message the developer"],[aria-label="Student messages"],link').forEach(e => e.remove());
  for (const b of clone.querySelectorAll('button')) if (b.textContent.trim() === 'Widget ideas') b.remove();   // the owner's own button
  for (const el of clone.querySelectorAll('*')) {
    for (const a of [...el.attributes]) if (/^(href|id|for|title|name|tabindex|on|src$|data-tour|draggable|autofocus|aria-(labelledby|controls|describedby|live))/.test(a.name)) el.removeAttribute(a.name);
    if (el.tagName === 'SELECT' || el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'BUTTON') el.setAttribute('tabindex', '-1');
  }
  marked.forEach(el => el.removeAttribute('data-st'));
  const dyn = /:(hover|focus-visible|focus-within|focus|active)(?![\w-])/g;
  const pseudo = /::?(before|after|placeholder|marker|backdrop|selection|-webkit-[\w-]+)(\([^)]*\))?(?![\w-])/g;
  const used = sel => {
    if (/data-theme|focus-mode/.test(sel)) return false;
    const test = sel.replace(pseudo, '').replace(/:not\(\s*:(hover|focus[\w-]*|active)\s*\)/g, '').replace(dyn, '').replace(/:root|:host/g, 'html').trim() || '*';
    try { return test === 'html' || test === 'body' || !!document.querySelector(test.replace(/[>+~]\s*$/, '')); } catch { return true; }
  };
  const fix = s => s.replace(/:root/g, ':host').replace(/(^|[\s,>])(html|body)(?=[\s,.{:>]|$)/g, '$1.snap').replace(/:hover/g, '.is-hover').replace(/:focus-visible|:focus-within|:focus(?![\w-])/g, '.is-focus')
    .replace(/(\d*\.?\d+)vh/g, (_, n) => `${(n * vh) / 100}px`).replace(/(\d*\.?\d+)vw/g, (_, n) => `${(n * vw) / 100}px`).replace(/(\d*\.?\d+)dvh/g, (_, n) => `${(n * vh) / 100}px`);
  const out = [];
  const splitSel = t => t.split(/,(?![^(]*\))/);
  const walk = (rules, into) => {
    for (const r of rules) {
      if (r instanceof CSSStyleRule) {
        const keep = splitSel(r.selectorText).filter(used);
        if (!keep.length) continue;
        const body = r.cssText.slice(r.cssText.indexOf('{'));
        into.push(fix(`${keep.join(',')}${body}`));
      } else if (r instanceof CSSMediaRule) { if (matchMedia(r.conditionText).matches) walk(r.cssRules, into); }
      else if (r instanceof CSSKeyframesRule) into.push(r.cssText);
      else if (r.constructor.name === 'CSSContainerRule') { const inner = []; walk(r.cssRules, inner); if (inner.length) into.push(`${r.cssText.slice(0, r.cssText.indexOf('{'))}{${inner.join('')}}`); }
      else if (r.cssRules) walk(r.cssRules, into);
    }
  };
  for (const s of document.styleSheets) { try { walk(s.cssRules, out); } catch { /* fonts */ } }
  return { html: clone.innerHTML.replaceAll(' — ', ': '), rules: out };
}

async function shoot(browser, kind, size, scenes) {
  const css = new Set(), htmls = {};
  for (const [name, run] of scenes) {
    // A new browser each: a timer started in one isn't running in the next.
    const ctx = await browser.newContext({ viewport: size, ...(kind === 'mobile' ? { hasTouch: true, isMobile: true } : {}) });
    await ctx.addInitScript(() => { localStorage.setItem('soma_updates_off', '1'); localStorage.setItem('soma_demo_calm', '1'); });
    const page = await ctx.newPage();
    try {
      await run(page, async (as = name) => { await page.waitForTimeout(500); await page.mouse.move(1, 1); const { html, rules } = await page.evaluate(capture); rules.forEach(r => css.add(r)); htmls[as] = html; if (process.env.SHOT) await page.screenshot({ path: `${process.env.SHOT}/${kind}-${as}.png` }); });
      console.log(kind, name, 'ok');
    } catch (e) { console.log(kind, name, 'FAILED', String(e).slice(0, 300)); }
    await ctx.close();
  }
  mkdirSync('public/landing', { recursive: true });
  const body = JSON.stringify({ size, css: [...css].join('\n'), scenes: htmls });
  writeFileSync(`public/landing/${kind}.json`, body);
  console.log(kind, `${Math.round(body.length / 1024)} KB`, Object.entries(htmls).map(([k, v]) => `${k} ${Math.round(v.length / 1024)}`).join(', '));
}
const go = async (page, path) => { await page.goto(BASE + path); await page.getByRole('heading', { level: 1 }).first().waitFor(); await page.waitForTimeout(1800); };

// Without loading the page again, which would start the demo over.
const within = async (page, path) => { await page.evaluate(u => { history.pushState({}, '', u); dispatchEvent(new PopStateEvent('popstate')); }, path); await page.waitForTimeout(2200); };
const top = page => page.locator('main').first().evaluate(e => { e.scrollTop = 0; });
const ask = async (page, words) => { await page.getByRole('textbox').first().fill(words); await page.getByRole('button', { name: /^Send/ }).first().click(); await page.getByRole('button', { name: /^Accept/ }).first().waitFor({ timeout: 15000 }); await page.waitForTimeout(800); };

const scenes = mobile => [
  ['deadlines', async (p, snap) => { await go(p, '/deadlines'); await snap(); }],
  ['home', async (p, snap) => {
    await go(p, '/dashboard'); await snap();
    if (mobile) await p.locator('[data-widget=plan]').evaluate(e => e.scrollIntoView({ block: 'start' }));
    await p.getByRole('button', { name: /^Start focus: Physics reading/ }).first().click(); await p.waitForTimeout(1500);
    await snap('focus');
  }],
  ['loose', async (p, snap) => {
    await go(p, '/dashboard');
    const fold = p.getByRole('button', { name: /loose end/i }).first();
    await fold.scrollIntoViewIfNeeded(); await fold.click(); await p.waitForTimeout(600);
    await p.locator('[class*=looseOne]').first().evaluate(e => e.scrollIntoView({ block: 'center' }));
    await snap();
    await p.getByRole('button', { name: /Next loose end/i }).first().click(); await snap('loose2');
  }],
  ['week', async (p, snap) => {
    await go(p, '/dashboard'); const week = p.locator('[data-widget=calendar]');
    await week.evaluate(e => e.scrollIntoView({ block: 'center' })); await snap();
    if (mobile) return;
    await week.getByRole('button', { name: /^Edit: Review §15.2/ }).first().dragTo(week.getByRole('button', { name: /^Saturday/ }));
    await p.waitForTimeout(1800); await week.evaluate(e => { e.scrollIntoView({ block: 'center' }); e.querySelectorAll('*').forEach(x => { x.scrollTop = 0; }); }); await snap('week2');
  }],
  ['ai', async (p, snap) => {
    await go(p, '/ai'); await p.getByRole('button', { name: 'New chat' }).click(); await snap();
    await p.getByPlaceholder('Message Soma…').fill('plan my Sunday, orgo first');
    await p.getByRole('button', { name: 'Send', exact: true }).click(); await p.getByRole('button', { name: /^Accept/ }).first().waitFor({ timeout: 15000 }); await snap('aiAsked');
    await p.getByRole('button', { name: /^Accept all/ }).first().click(); await p.waitForTimeout(7000); await snap('aiDone');
  }],
  ['planit', async (p, snap) => {
    await go(p, '/deadlines'); await p.getByRole('button', { name: 'Plan it: WebAssign 10.2' }).click({ force: true }); await p.waitForTimeout(2500); await snap();
    await p.getByRole('button', { name: 'Schedule it' }).click(); await p.waitForTimeout(3500); await snap('planned');
  }],
  // For the reviews' clips.
  ['pinned', async (p, snap) => {
    // A phone pins from the block's own page, so there it starts with what is pinned already.
    await go(p, '/dashboard'); if (!mobile) { await p.getByRole('button', { name: /^Edit: Psych Quizlet/ }).first().hover(); await p.getByRole('button', { name: /^Pin: Psych Quizlet/ }).first().click(); await p.waitForTimeout(1500); } await top(p); await snap();
    await ask(p, 'clear my evening, move it to tomorrow'); await p.locator('article:has([aria-label^="Accept"]), [class*=proposal]').first().evaluate(e => e.scrollIntoView({ block: 'center' })); await snap('asked');
    await p.getByRole('button', { name: /^Accept/ }).first().click(); await p.waitForTimeout(4000); await p.getByRole('button', { name: /^Today/ }).first().click(); await p.waitForTimeout(1200); await top(p); await snap('kept');
  }],
  ['sat', async (p, snap) => {
    await go(p, '/dashboard'); await p.getByRole('button', { name: /^Sat/ }).first().click(); await p.waitForTimeout(600);
    if (!mobile) for (const t of ['Young & Freedman Ch. 30 reading', 'Psych Quizlet: Ch. 11 terms']) { await p.getByRole('button', { name: `Edit: ${t}` }).first().hover(); await p.getByRole('button', { name: `Pin: ${t}` }).first().click(); await p.waitForTimeout(900); }
    await top(p); await snap();
    await ask(p, 'Saturday: fit in orgo practice, calc and my paper'); await top(p); await snap('satAsked');
    await p.getByRole('button', { name: /^Accept all/ }).first().click(); await p.waitForTimeout(5000); await top(p); await snap('satDone');
  }],
  ['fold', async (p, snap) => {
    await go(p, '/dashboard'); const f = p.getByRole('button', { name: /loose end/i }).first(); await f.evaluate(e => e.scrollIntoView({ block: 'center' })); await snap();
    await f.click(); await p.getByRole('button', { name: 'It’s done' }).first().click(); await p.waitForTimeout(2500);
    const middle = () => p.locator('[class*=looseOne]').first().evaluate(e => e.scrollIntoView({ block: 'center' }));
    await middle(); await snap('looseB');
    await p.getByRole('button', { name: /Next loose end/i }).click(); await p.waitForTimeout(400); await middle(); await snap('looseC');
    await p.getByRole('button', { name: 'Catch up' }).click(); await p.getByRole('button', { name: 'Add to my plan' }).waitFor(); await p.waitForTimeout(900);
    await p.getByRole('button', { name: 'Add to my plan' }).evaluate(e => e.scrollIntoView({ block: 'end' })); await snap('catch');
    await p.getByRole('button', { name: 'Add to my plan' }).click(); await p.waitForTimeout(3000); const all = p.getByRole('button', { name: /^Accept all/ }).first(); if (await all.count()) { await all.click(); await p.waitForTimeout(6000); } await top(p); await snap('caught');
  }],
  ['gcalNo', async (p, snap) => {
    await p.addInitScript(() => localStorage.setItem('soma_demo_no_google', '1'));
    await go(p, '/settings'); await p.getByRole('button', { name: 'Integrations', exact: true }).click(); await p.waitForTimeout(800); await snap();
  }],
  ['gcalYes', async (p, snap) => {
    await go(p, '/settings'); await p.getByRole('button', { name: 'Integrations', exact: true }).click(); await p.waitForTimeout(800);
    await p.getByRole('button', { name: /mchen27/ }).click(); await p.waitForTimeout(800); await snap();
  }],
  ['site', async (p, snap) => {
    await go(p, '/settings'); await p.getByRole('button', { name: 'Courses', exact: true }).click(); await p.getByRole('button', { name: /Import deadlines/ }).click(); await p.waitForTimeout(500);
    const field = p.getByLabel('Course website address'), middle = () => field.evaluate(e => e.scrollIntoView({ block: 'center' }));
    await field.evaluate(e => { e.blur(); }); await middle(); await snap();
    await field.fill('https://cs2110.campus.edu'); await p.getByRole('button', { name: 'Find deadlines' }).click(); await p.getByRole('button', { name: /^Import \d/ }).waitFor(); await p.waitForTimeout(500); await middle(); await snap('siteFound');
    await p.getByRole('button', { name: /^Import \d/ }).click(); await p.getByText('Added to').waitFor(); await p.waitForTimeout(600); await middle(); await snap('siteDone');
    await within(p, '/tasks'); await snap('tasks');
    for (let i = 0; i < 2; i++) { await p.getByRole('button', { name: 'Schedule', exact: true }).nth(1).click(); await p.waitForTimeout(3500); await p.locator('main').first().evaluate(e => { e.scrollTop = 0; }); await snap(i ? 'tasks2' : 'tasks1'); }
    await within(p, '/dashboard'); const week = p.locator('[data-widget=calendar]'); await week.evaluate(e => e.scrollIntoView({ block: 'center' })); await snap('placed');
  }],
  ['checked', async (p, snap) => {
    await go(p, '/dashboard'); if (mobile) return;
    await p.getByRole('button', { name: 'Edit: Calc III written problem set 7', exact: true }).hover(); await p.getByRole('button', { name: 'Complete: Calc III written problem set 7' }).click(); await p.waitForTimeout(2500); await p.locator('main').first().evaluate(e => { e.scrollTop = 0; }); await snap();
  }],
  ['insights', async (p, snap) => { await go(p, '/insights'); await snap(); }],
];
const browser = await chromium.launch();
await shoot(browser, 'desktop', { width: 1440, height: 900 }, scenes(false));
if (!process.env.DESKTOP_ONLY) await shoot(browser, 'mobile', { width: 390, height: 640 }, scenes(true));
await browser.close();
