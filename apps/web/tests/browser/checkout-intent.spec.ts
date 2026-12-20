import { expect } from "@playwright/test";
import { test } from "./auth-fixture";

test.use({ billing: true });

test("the pricing form posts one browser intent per checkout attempt", async ({ page, auth }) => {
  const submits: string[][] = [];
  await page.route(auth.origin + "/api/billing/checkout", async route => {
    submits.push(new URLSearchParams(route.request().postData() ?? "").getAll("checkout_intent"));
    await route.fulfill({ status: 204 });
  });
  await page.goto(auth.origin + "/sign-in?next=%2Fpricing%3Fcurrency%3DGBP");
  await page.getByRole("link", { name: /Continue with Google/ }).click();
  await expect(page).toHaveURL(auth.origin + "/pricing?currency=GBP");
  const form = page.locator('form[action="/api/billing/checkout"]');
  // Server-rendered enabled with a fresh 64-hex intent so no-JS and pre-hydration submits also deduplicate retries.
  await expect(form.locator('input[name="checkout_intent"]')).toBeEnabled();
  await expect(form.locator('input[name="checkout_intent"]')).toHaveValue(/^[a-f0-9]{64}$/);
  const submit = async () => {
    const count = submits.length;
    await form.getByRole("button").click();
    await expect.poll(() => submits.length).toBe(count + 1);
    const intents = submits.at(-1)!;
    expect(intents).toHaveLength(1);
    expect(intents[0]).toMatch(/^[a-f0-9]{64}$/);
    return intents[0];
  };

  const attempt = await submit();
  expect(await submit()).toBe(attempt);
  await page.goto(auth.origin + "/pricing?currency=GBP&billing=unavailable");
  expect(await submit()).toBe(attempt);
  await page.goto(auth.origin + "/pricing?currency=USD&billing=unavailable");
  const usd = await submit();
  expect(usd).not.toBe(attempt);
  await page.goto(auth.origin + "/pricing?currency=USD");
  expect(await submit()).not.toBe(usd);
});

for (const mode of ["nojs", "delayed"] as const) {
  test("timeout retry creates one checkout for same currency and a fresh checkout on currency change (" + mode + ")", async ({ browser, auth, viewport, isMobile, hasTouch }) => {
    const context = await browser.newContext({ viewport, isMobile, hasTouch, ignoreHTTPSErrors: true, javaScriptEnabled: mode !== "nojs", serviceWorkers: "block" });
    const page = await context.newPage();
    try {
      await page.route("https://checkout.stripe.com/**", route => route.fulfill({ body: "Fixture Checkout" }));
      await page.goto(auth.origin + "/sign-in?next=%2Fpricing%3Fcurrency%3DGBP");
      await page.getByRole("link", { name: /Continue with Google/ }).click();
      await expect(page).toHaveURL(auth.origin + "/pricing?currency=GBP");
      let release = () => {};
      if (mode === "delayed") {
        const held = new Promise<void>(resolve => { release = resolve; });
        await page.route(/\.js(?:\?|$)/, async route => { await held; await route.continue(); });
        await page.goto(auth.origin + "/pricing?currency=GBP", { waitUntil: "commit" });
      }
      const form = page.locator('form[action="/api/billing/checkout"]');
      await expect(form.locator('input[name="checkout_intent"]')).toHaveValue(/^[a-f0-9]{64}$/);
      // First attempt times out upstream AFTER Money creates the session, redirecting back with billing=unavailable.
      auth.checkoutControl.timeoutNext = 1;
      await form.getByRole("button").click();
      await expect(page).toHaveURL(auth.origin + "/pricing?currency=GBP&billing=unavailable");
      expect(auth.checkouts).toHaveLength(1);
      expect(auth.checkoutKeys[0]).toMatch(/^lockdocs-lockdocs_pro_seat_year-[a-f0-9]{64}$/);
      // Retry same currency (GBP): MUST replay the exact same idempotency-key and create ZERO duplicate checkout!
      await form.getByRole("button").click();
      await expect(page).toHaveURL("https://checkout.stripe.com/fixture");
      expect(auth.checkouts).toHaveLength(1);
      expect(auth.checkoutKeys).toHaveLength(2);
      expect(auth.checkoutKeys[1]).toBe(auth.checkoutKeys[0]);
      // Switch currency to USD: MUST use a brand-new idempotency-key and create a new USD checkout (never reuse GBP)!
      await page.goto(auth.origin + "/pricing?currency=USD&billing=unavailable", { waitUntil: mode === "delayed" ? "commit" : "domcontentloaded" });
      await form.getByRole("button").click();
      await expect(page).toHaveURL("https://checkout.stripe.com/fixture/2");
      expect(auth.checkouts).toHaveLength(2);
      expect(auth.checkouts[0]).toMatchObject({ currency_code: "GBP" });
      expect(auth.checkouts[1]).toMatchObject({ currency_code: "USD" });
      expect(auth.checkoutKeys[2]).not.toBe(auth.checkoutKeys[0]);
      release();
    } finally { await context.close(); }
  });
}
