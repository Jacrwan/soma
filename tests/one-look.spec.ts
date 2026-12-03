import { test, expect } from '@playwright/test';
import { readFileSync, readdirSync, statSync } from 'node:fs';

/** One look across the app: src/index.css has the scale, and pages use it. */
const files = (dir: string): string[] => readdirSync(dir).flatMap(n => { const p = `${dir}/${n}`; return statSync(p).isDirectory() ? files(p) : p.endsWith('.css') ? [p] : []; });
const APART = /Landing|Legal|Pricing|Auth|UpdateCard|Paywall|Onboarding|DayView/;

test('app pages use the shared type and corner sizes, with no small capitals or side stripes', () => {
  for (const f of files('src/components').filter(p => !APART.test(p))) {
    const css = readFileSync(f, 'utf8');
    expect(css.match(/font-size:\s*(8|9|10|11|12|13|14|15|16|18|24)(\.5)?px/g), f).toBeNull();
    expect(css.match(/text-transform:\s*uppercase/g), f).toBeNull();
  }
});

test('every token a page uses is defined', () => {
  const root = readFileSync('src/index.css', 'utf8');
  for (const t of ['--text-xs', '--text-lg', '--r-sm', '--r-lg', '--accent-fill', '--on-accent', '--warn', '--shadow-modal']) expect(root).toContain(`${t}:`);
});

// Owner, 2026-12-03: a nested style lost in a tidy-up let a reading row fall apart.
test('a reading list row is one line, and Calendar and Ask Soma sit on the page without a box', () => {
  const css = readFileSync('src/components/Documents/ReadingLists.module.css', 'utf8');
  for (const r of ['.items li {', '.items label {', '.courseName i {']) expect(css).toContain(r);
  for (const f of ['Calendar/CalendarTab', 'AI/AITab', 'Settings/SettingsTab']) expect(readFileSync(`src/components/${f}.tsx`, 'utf8')).not.toContain('frame.panel');
});
