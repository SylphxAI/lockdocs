import { expect, test } from "@playwright/test";

test("Quickstart commands stay together while web fonts load", async ({ page }) => {
  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  await page.route(/.woff2$/, async route => { await held; await route.continue(); });
  await page.addInitScript(() => {
    const shifts: number[] = [];
    Object.assign(window, { shifts });
    new PerformanceObserver(list => {
      for (const entry of list.getEntries()) {
        if ("value" in entry) shifts.push(Number(entry.value));
      }
    }).observe({ type: "layout-shift", buffered: true });
  });
  const command = page.locator(".doc-body p").getByText("uvx lockdocs", { exact: true });
  try {
    await page.goto("/guide", { waitUntil: "domcontentloaded" });
    await expect(command).toBeVisible();
    expect(await command.evaluate(el => el.getClientRects().length)).toBe(1);
  } finally {
    release();
  }
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  expect(await command.evaluate(el => el.getClientRects().length)).toBe(1);
  const shifts = await page.evaluate(() => (window as Window & { shifts?: number[] }).shifts!);
  expect(shifts.reduce((sum, value) => sum + value, 0)).toBeLessThanOrEqual(page.viewportSize()!.width === 390 ? 0.02 : 0.003);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
});
