import { expect } from "@playwright/test";
import { locales, localizedPath } from "../../src/lib/locales";
import { test } from "./auth-fixture";

test.use({ billing: true });
for (const colorScheme of ["light", "dark"] as const) {
  // These are anonymous, read-only visits: one isolated app per scheme and viewport.
  test("fresh consent leaves sign-in reachable in every locale: " + colorScheme, async ({ page, auth }) => {
    auth.methods.passkey = true;
    auth.methods.email_otp = true;
    await page.emulateMedia({ colorScheme });
    const errors: string[] = [];
    page.on("pageerror", error => errors.push(error.message));
    page.on("console", message => { if (message.type() === "error") errors.push(message.text()); });
    async function check(selector: string) {
      await expect(page.locator(".cookie-actions button").first()).toBeEnabled();
      await page.evaluate(() => document.fonts.ready);
      await expect(page.locator(selector).first()).toBeVisible();
      const misses = await page.locator(selector).evaluateAll(controls => {
        const limit = document.querySelector(".cookie-panel")!.getBoundingClientRect().top;
        return controls.filter(control => {
          const { x, width, top, bottom } = control.getBoundingClientRect();
          const hit = document.elementFromPoint(x + width / 2, bottom - 3);
          return top < 0 || bottom > limit || !control.contains(hit);
        }).map(control => control.textContent);
      });
      expect(misses).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    }
    for (const locale of locales) await test.step(locale, async () => {
      await page.context().clearCookies();
      await page.goto(auth.origin + localizedPath("/pricing", locale));
      await check(".plan-pro .button.primary");
      await page.locator(".plan-pro .button.primary").click();
      await expect(page.locator(".auth-passkey")).toBeVisible();
      await check(".unified-auth .button");
      // Simulate longer translations without changing consent.
      await page.locator(".cookie-panel p").first().evaluate(copy => {
        copy.prepend("Optionale Analyse und personalisierte Werbung. ");
      });
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      await check(".unified-auth .button");
      expect(errors).toEqual([]);
    });
  });
}
