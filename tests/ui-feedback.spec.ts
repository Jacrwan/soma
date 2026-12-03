import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';

/** The owner's UI pass, 2026-12-03: small promises that are easy to undo by accident. */
const read = (p: string) => readFileSync(p, 'utf8');

test('a block opens over the page’s right side, from the plan and the week alike', () => {
  const grid = read('src/components/DashboardV2/WidgetGrid.tsx');
  expect(grid).toContain('{panel && !customizing && <div className={styles.panelAside}');
  expect(grid).not.toContain('withPanel');
});
test('widgets’ scroll bars show only while scrolling', () => {
  expect(read('src/components/DashboardV2/WidgetGrid.tsx')).toContain("setAttribute?.('data-scrolling'");
  expect(read('src/components/DashboardV2/DashboardV2.module.css')).toContain('[data-scrolling]{scrollbar-color');
});
test('the pin comes after the length', () => {
  const s = read('src/components/DashboardV2/DashboardV2.tsx');
  expect(s.indexOf('styles.rowLen')).toBeLessThan(s.indexOf('styles.rowPinSpot'));
});
test('the tour’s box doesn’t glide while the page scrolls', () => {
  expect(read('src/components/Onboarding/Walkthrough.module.css')).toContain('.spotlight[data-gliding]');
});
test('votes are private: no student can read the table, and posting is the owner’s', () => {
  const sql = read('widget_votes_migration.sql');
  expect(sql).toContain('REVOKE ALL ON widget_votes FROM anon, authenticated');
  expect(sql).toContain('AND posted_at IS NULL');
});
