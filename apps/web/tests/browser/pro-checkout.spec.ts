import { expect } from "@playwright/test";
import { test } from "./auth-fixture";

test.use({ billing: true });

for (const colorScheme of ["light", "dark"] as const) {
  for (const zh of [false, true]) {
    const path = zh ? "/zh-TW/pricing" : "/pricing";
    test(path + " keeps the annual commitment clear after sign-in · " + colorScheme, async ({ page, auth }) => {
      await page.emulateMedia({ colorScheme });
      const url = auth.origin + path + "?currency=GBP";
      await page.goto(url);
      const card = page.locator(".plan-pro");
      await card.getByRole("link", { name: zh ? /購買 Lockdocs Pro/ : /Get Lockdocs Pro/ }).click();
      await page.getByRole("link", { name: zh ? "使用 Google 登入" : "Continue with Google", exact: true }).click();
      await expect(page).toHaveURL(url);
      const checkout = card.getByRole("button", { name: zh ? "繼續安全結帳" : "Continue to secure checkout", exact: true });
      await expect(checkout).toBeVisible();
      await expect(checkout).toHaveAccessibleDescription(zh
        ? "年費 £99，一次付清，已含稅。每年自動續訂，可在帳戶中取消續訂。"
        : "£99 billed upfront, tax included. Renews annually unless you cancel in Account.");
      await expect(card.locator("#checkout-terms")).toBeVisible();
      await page.locator(".currency-picker").getByText("HKD").click();
      await expect(checkout).toHaveAccessibleDescription(zh
        ? "年費 HK$938，一次付清，已含稅。每年自動續訂，可在帳戶中取消續訂。"
        : "HK$938 billed upfront, tax included. Renews annually unless you cancel in Account.");
      await expect(card.locator('input[name="currency"]')).toHaveValue("HKD");
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
      expect(auth.checkouts).toEqual([]);
    });
  }
}
