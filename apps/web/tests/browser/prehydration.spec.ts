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
