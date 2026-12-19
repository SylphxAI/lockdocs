import { expect, test } from "@playwright/test";
import { locales, localizedPath, ogLocale } from "../../src/lib/locales";

for (const colorScheme of ["light", "dark"] as const) {
  for (const locale of locales) {
    test(locale + " regional storefront · " + colorScheme, async ({ page }) => {
      const errors: string[] = [];
      page.on("pageerror", e => errors.push(e.message));
      page.on("console", e => { if (e.type() === "error") errors.push(e.text()); });
      await page.emulateMedia({ colorScheme });
      await page.goto(localizedPath("/", locale));
      for (const route of ["/", "/docs", "/playground", "/pricing"]) {
        const path = localizedPath(route, locale);
        if (route !== "/") await page.locator('.main-nav a[href="' + path + '"]').click();
        await expect(page.locator("html")).toHaveAttribute("lang", locale);
        await expect(page.locator("main h1").first()).toBeVisible();
        await expect(page.locator('head link[rel="canonical"]')).toHaveAttribute("href", "https://lockdocs.sylphx.com" + path);
        await expect(page.locator('head link[rel="alternate"]')).toHaveCount(11);
        await expect(page.locator('meta[property="og:locale"]')).toHaveAttribute("content", ogLocale[locale]);
        await page.evaluate(() => document.fonts.ready);
        expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), path).toBe(0);
        if (route === "/playground") await expect(page.locator("#lockfile")).toBeVisible();
        if (route === "/pricing" || route === "/") {
          const schema = await page.locator('script[type="application/ld+json"]').evaluateAll(nodes => nodes.map(n => JSON.parse(n.textContent!)).find(o => o["@type"] === "FAQPage"));
          expect(schema.inLanguage).toBe(locale);
          expect(schema.mainEntity.map((item: {name: string}) => item.name)).toEqual(await page.locator("#faq summary").allTextContents());
        }
      }
      expect(errors).toEqual([]);
    });
  }
}
