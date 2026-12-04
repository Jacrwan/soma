import { test, expect, type Page } from '@playwright/test';

// 2026-12-04: on a proposed block, Accept and Dismiss stacked one above the
// other. The owner wants them side by side, centred in the row.
async function proposal(page: Page) {
  await page.goto('/dashboard-v2');
  await page.getByLabel('What do you need to work on?').fill('Read history');
  await page.getByRole('button', { name: 'Send to Soma', exact: true }).click();
  const card = page.locator('article').filter({ hasText: 'Read history' }).filter({ has: page.getByRole('button', { name: 'Accept', exact: true }) });
  const accept = await card.getByRole('button', { name: 'Accept', exact: true }).boundingBox();
  const dismiss = await card.getByRole('button', { name: 'Dismiss', exact: true }).boundingBox();
  const row = await card.boundingBox();
  return { accept: accept!, dismiss: dismiss!, row: row! };
}

for (const width of [1280, 1050, 700]) {
  test(`Accept and Dismiss sit side by side on a proposal (${width}px)`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const { accept, dismiss, row } = await proposal(page);
    const mid = (b: { y: number; height: number }) => b.y + b.height / 2;
    expect(Math.abs(mid(accept) - mid(dismiss))).toBeLessThan(2);
    expect(dismiss.x).toBeGreaterThanOrEqual(accept.x + accept.width);
    if (width >= 1050) expect(Math.abs(mid(accept) - mid(row))).toBeLessThan(4);
  });
}
