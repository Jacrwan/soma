import type { Locator, Page } from '@playwright/test';
import { expect } from '@playwright/test';

/** Today's plan keeps its small decisions behind one line (LooseEnds.tsx); this opens it and goes to the one with `target` in it. */
export async function looseEnd(page: Page, target: Locator) {
  await expect(page.getByRole('button', { name: /\d+ loose ends?/ })).toBeVisible();
  const line = page.getByRole('button', { name: /\d+ loose ends?/ });
  if (await line.getAttribute('aria-expanded') === 'false') await line.click();
  await expect(async () => {
    for (let i = 0; i < 12 && !(await target.count()); i++) {
      const later = page.getByRole('button', { name: 'Next loose end' });
      if (!(await later.count())) break;
      await later.click();
    }
    expect(await target.count()).toBeGreaterThan(0);
  }).toPass({ timeout: 6000 });
  return target.first();
}
