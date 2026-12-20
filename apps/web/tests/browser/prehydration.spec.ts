import { expect, type Locator, type Page } from "@playwright/test";
import { test } from "./auth-fixture";

test.use({ billing: true });

async function delayScripts(page: Page) {
  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  await page.route(/\.js(?:\?|$)/, async route => { await held; await route.continue(); });
  return release;
}

async function rawClick(page: Page, target: Locator) {
  await target.evaluate(node => node.scrollIntoView({ block: "center", behavior: "instant" }));
  const box = (await target.boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
}

for (const race of [false, true]) {
  test(`one native checkout ${race ? "during" : "before"} hydration`, async ({ page, auth }) => {
    await page.goto(auth.origin + "/sign-in?next=%2Fpricing");
    await page.getByRole("link", { name: /Continue with Google/ }).click();
    await expect(page).toHaveURL(auth.origin + "/pricing");
    await page.route("https://checkout.stripe.com/**", route => route.fulfill({ body: "Fixture" }));
    const release = await delayScripts(page);
    const posts: string[] = [];
    page.on("request", request => { if (request.url().endsWith("/api/billing/checkout")) posts.push(request.method()); });
    await page.goto(auth.origin + "/pricing?currency=GBP", { waitUntil: "commit" });
    const buy = page.getByRole("button", { name: "Continue to secure checkout" });
    await expect(buy).toBeVisible();
    const response = page.waitForResponse(r => r.url().endsWith("/api/billing/checkout"));
    if (race) release();
    await rawClick(page, buy);
    expect((await response).status()).toBe(302);
    release();
    await expect(page).toHaveURL("https://checkout.stripe.com/fixture");
    expect(posts).toEqual(["POST"]);
    expect(auth.checkouts).toMatchObject([{ currency_code: "GBP", metadata: { entry_surface: "pricing" } }]);
  });
}

test("footer opens settings and a native choice writes once before hydration", async ({ page, auth }) => {
  const release = await delayScripts(page);
  await page.context().addCookies([{ name: "__Host-lockdocs-signal-choice", value: "analytics_only", url: auth.origin, secure: true }]);
  const posts: string[] = [];
  page.on("request", r => { if (r.url().endsWith("/api/consent")) posts.push(r.method()); });
  await page.goto(auth.origin + "/pricing", { waitUntil: "commit" });
  await rawClick(page, page.getByRole("button", { name: "Cookie settings", exact: true }));
  const response = page.waitForResponse(r => r.url().endsWith("/api/consent"));
  await rawClick(page, page.getByRole("button", { name: "Reject optional" }));
  expect(await (await response).headerValues("set-cookie")).toHaveLength(1);
  await expect(page).toHaveURL(auth.origin + "/pricing");
  release();
  await page.waitForLoadState();
  await expect(page.getByRole("button", { name: "Reject optional" })).toHaveCount(0);
  expect(posts).toEqual(["POST"]);
  expect(await page.context().cookies()).toContainEqual(expect.objectContaining({ name: "__Host-lockdocs-signal-choice", value: "denied" }));
});

const localizedCases = [
  {
    locale: "en", path: "/pricing", currency: "GBP", price: "£99/yr",
    settings: "Cookie settings", reject: "Reject optional",
    notice: "Checkout isn’t available right now. No payment was confirmed here.",
    signInCta: "Get Lockdocs Pro — £99/yr", google: /Continue with Google/,
    checkoutCta: "Continue to secure checkout",
  },
  {
    locale: "zh-TW", path: "/zh-TW/pricing", currency: "HKD", price: "HK$938／年",
    settings: "Cookie 設定", reject: "拒絕選用項目",
    notice: "目前無法結帳，尚未確認任何付款。",
    signInCta: "購買 Lockdocs Pro — HK$938／年", google: /Google/,
    checkoutCta: "繼續安全結帳",
  },
] as const;

for (const c of localizedCases) {
  for (const mode of ["native", "script"] as const) {
    test("cookie settings preserves " + c.locale + " " + c.currency + ", entry_surface, billing notice and sign-in return (" + mode + ")", async ({ page, auth }) => {
      const startUrl = auth.origin + c.path + "?currency=" + c.currency + "&entry_surface=home_pro_band&billing=unavailable";
      const returnUrl = auth.origin + c.path + "?currency=" + c.currency + "&entry_surface=home_pro_band";
      await page.context().addCookies([{ name: "__Host-lockdocs-signal-choice", value: "analytics_only", url: auth.origin, secure: true }]);
      const release = mode === "native" ? await delayScripts(page) : () => {};
      await page.goto(startUrl, { waitUntil: mode === "native" ? "commit" : "load" });
      await expect(page.locator(".plan-pro .plan-price")).toHaveText(c.price);
      await expect(page.getByRole("status")).toContainText(c.notice);
      const footerBtn = page.getByRole("button", { name: c.settings, exact: true });
      if (mode === "native") {
        await rawClick(page, footerBtn);
        await expect(page).toHaveURL(startUrl + "&cookie_settings=1");
        await expect(page.locator(".plan-pro .plan-price")).toHaveText(c.price);
        await expect(page.getByRole("status")).toContainText(c.notice);
        const consentRes = page.waitForResponse(r => r.url().endsWith("/api/consent"));
        await rawClick(page, page.getByRole("button", { name: c.reject, exact: true }));
        expect((await consentRes).status()).toBe(303);
        await expect(page).toHaveURL(startUrl);
      } else {
        await footerBtn.click();
        await expect(page.getByRole("button", { name: c.reject, exact: true })).toBeVisible();
        await page.getByRole("button", { name: c.reject, exact: true }).click();
        await expect(page.getByRole("button", { name: c.reject, exact: true })).toHaveCount(0);
        await expect(page).toHaveURL(startUrl);
      }
      await expect(page.locator(".plan-pro .plan-price")).toHaveText(c.price);
      await expect(page.locator('.currency-picker a[aria-current="page"]')).toHaveText(c.currency);
      await expect(page.getByRole("status")).toContainText(c.notice);
      expect(await page.context().cookies()).toContainEqual(expect.objectContaining({ name: "__Host-lockdocs-signal-choice", value: "denied" }));
      expect(auth.checkouts).toEqual([]);
      release();
      await page.waitForLoadState();
      await page.getByRole("link", { name: c.signInCta }).click();
      await page.getByRole("link", { name: c.google }).click();
      await expect(page).toHaveURL(returnUrl);
      await expect(page.locator(".plan-pro .plan-price")).toHaveText(c.price);
      await expect(page.locator('.currency-picker a[aria-current="page"]')).toHaveText(c.currency);
      await expect(page.locator('form[action="/api/billing/checkout"] input[name="currency"]')).toHaveValue(c.currency);
      await expect(page.locator('form[action="/api/billing/checkout"] input[name="entry_surface"]')).toHaveValue("home_pro_band");
      await expect(page.getByRole("button", { name: c.checkoutCta })).toBeVisible();
      expect(auth.checkouts).toEqual([]);
    });
  }
}
