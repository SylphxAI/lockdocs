import { expect } from "@playwright/test";
import { test } from "./auth-fixture";

test.use({ billing: true });
test("language picker carries HKD through sign-in and native checkout", async ({ page, auth }) => {
  const search = "?currency=HKD&entry_surface=home_pro_band";
  await page.goto(auth.origin + "/es/pricing" + search);
  await page.locator(".plan-pro .primary").click();
  await expect(page.locator(".sign-in-card")).toBeVisible();
  await page.locator(".locale-picker").selectOption("fr");
  await expect(page.locator("html")).toHaveAttribute("lang", "fr");
  await expect(page.locator(".purchase-resume")).toContainText("HK$938");
  await page.locator('a[href^="/api/auth/google"]').click();
  const back = auth.origin + "/fr/pricing" + search;
  await expect(page).toHaveURL(back);
  await page.route("https://checkout.stripe.com/fixture", route => route.fulfill({ status: 200, body: "Fixture" }));
  await page.locator(".plan-pro button.primary").click();
  await expect(page).toHaveURL("https://checkout.stripe.com/fixture");
  expect(auth.checkouts).toMatchObject([{ currency_code: "HKD", cancel_url: back,
    success_url: auth.origin + "/dashboard?billing=return&session_id={CHECKOUT_SESSION_ID}&lang=fr&currency=HKD" }]);
  // The account can still be Free while the payment confirmation is pending.
  await page.goto(auth.origin + "/dashboard?billing=return&lang=fr&currency=HKD");
  await expect(page.getByRole("link", { name: /See plans/ })).toHaveAttribute("href", "/fr/pricing?currency=HKD");
});
