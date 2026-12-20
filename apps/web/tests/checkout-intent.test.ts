import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { checkout, resolveCheckoutIntent } from "../src/lib/money";
import { attemptIntent, attemptLifetime, checkoutIntent, checkoutRetryCookie } from "../src/lib/checkout-intent";

const app = "https://lockdocs.example.test";
const identity = "https://identity.example.test";
const api = "https://sylphx.example.test";
const parent = "orgs/fixture/projects/fixture/envs/test";
const stripe = "https://checkout.stripe.com/fixture";
const config = {
  LOCKDOCS_APP_ORIGIN: app, LOCKDOCS_GA4_MEASUREMENT_ID: "G-7FKD0Q6R5H",
  SYLPHX_AUTH_URL: identity, SYLPHX_AUTH_ORGANIZATION_ID: "fixture-instance",
  SYLPHX_AUTH_SECRET_KEY: "fixture-auth", SYLPHX_PUBLISHABLE_KEY: "fixture-publishable-key",
  SYLPHX_MONEY_URL: api, SYLPHX_MONEY_PARENT: parent, SYLPHX_MONEY_API_KEY: "fixture-money-key",
  LOCKDOCS_CCR_TERMS_TEXT: "Fixture terms only.", LOCKDOCS_CCR_TERMS_VERSION: "fixture-version",
};
const intentA = "a".repeat(64);
const intentB = "0123456789abcdef".repeat(4);

function fixture(t: TestContext) {
  const previous = Object.fromEntries(Object.keys(config).map(name => [name, process.env[name]]));
  Object.assign(process.env, config);
  t.after(() => { for (const [name, value] of Object.entries(previous)) {
    if (value === undefined) delete process.env[name]; else process.env[name] = value;
  } });
  const creates: { key: string | null; body: unknown }[] = [];
  const bindings: unknown[] = [];
  const money = { user: "usr_checkout_fixture", reply: (): Response => Response.json({ name: parent + "/checkout_sessions/chk_fixture", url: stripe }) };
  t.mock.method(globalThis, "fetch", async (url: URL, init: RequestInit) => {
    if (url.href === identity + "/v1/client/session") return Response.json({
      session: { id: "fixture-session", instance_id: config.SYLPHX_AUTH_ORGANIZATION_ID, expires_at: Math.floor(Date.now() / 1000) + 300 },
      user: { id: money.user },
    });
    if (url.href === api + "/v1/" + parent + "/checkout_sessions") {
      creates.push({ key: new Headers(init.headers).get("idempotency-key"), body: JSON.parse(String(init.body)) });
      return money.reply();
    }
    bindings.push(JSON.parse(String(init.body)));
    return Response.json({ binding_id: "binding_fixture", checkout_session_id: "chk_fixture", processor_session_id: null,
      expires_at: "2026-11-24T00:00:00Z" }, { status: 201 });
  });
  async function start(intents: (string | File)[] = [], currency = "GBP") {
    const body = new FormData();
    body.set("currency", currency);
    body.set("entry_surface", "pricing");
    for (const intent of intents) body.append("checkout_intent", intent);
    const headers = { origin: app, "CF-IPCountry": "US", cookie: "__Host-lockdocs-session=identity_org_session_fixture; _ga=GA1.1.123456789.1788573000" };
    const response = await checkout(new Request(app + "/api/billing/checkout", { method: "POST", headers, body }));
    await new Promise(resolve => setImmediate(resolve));
    return { status: response.status, location: response.headers.get("location") };
  }
  return { creates, bindings, money, start };
}

test("the same intent sends the same scoped key; another intent, buyer or currency sends another", async t => {
  const { creates, money, start } = fixture(t);
  const redirect = { status: 302, location: stripe };
  assert.deepEqual(await start([intentA]), redirect);
  assert.deepEqual(await start([intentA]), redirect);
  assert.deepEqual(await start([intentB]), redirect);
  assert.deepEqual(await start([intentA], "USD"), redirect);
  money.user = "usr_other_buyer";
  assert.deepEqual(await start([intentA]), redirect);
  const keys = creates.map(({ key }) => key);
  assert.equal(keys[0], keys[1]);
  assert.equal(new Set(keys).size, 4);
  for (const key of keys) {
    assert.match(key ?? "", /^lockdocs-lockdocs_pro_seat_year-[a-f0-9]{64}$/);
    for (const raw of [intentA, intentB, "usr_"]) assert.ok(!key?.includes(raw));
  }
});

test("a missing, duplicate or malformed intent checks out exactly as before, without a key", async t => {
  const { creates, bindings, start } = fixture(t);
  const baseline = await start();
  assert.deepEqual(baseline, { status: 302, location: stripe });
  for (const intents of [[""], [intentA.toUpperCase()], [intentA.slice(1)], [intentA + "0"], [" " + intentA], ["g".repeat(64)],
    [intentA, intentA], [intentA, intentB], [new File([intentA], "intent")]]) {
    assert.deepEqual(await start(intents), baseline);
  }
  assert.equal(creates.length, 10);
  for (const { key, body } of creates) {
    assert.equal(key, null);
    assert.deepEqual(body, creates[0].body);
  }
  assert.equal(bindings.length, 10);
  for (const binding of bindings) assert.deepEqual(binding, bindings[0]);
});

test("an intent changes neither the Money body, the attribution binding nor any return path", async t => {
  const { creates, bindings, money, start } = fixture(t);
  assert.deepEqual(await start([intentA]), await start());
  assert.deepEqual(creates[0].body, creates[1].body);
  assert.deepEqual(creates[0].body && (creates[0].body as { success_url: string }).success_url,
    app + "/dashboard?billing=return&session_id={CHECKOUT_SESSION_ID}");
  assert.deepEqual(bindings[0], bindings[1]);
  const unavailable = { status: 303, location: app + "/pricing?currency=GBP&billing=unavailable" };
  for (const reply of [() => new Response(null, { status: 500 }), () => new Response(null, { status: 409 }),
    () => Response.json({ url: "https://example.test/not-stripe" }), () => { throw new TypeError("network"); }]) {
    money.reply = reply;
    assert.deepEqual(await start([intentA]), unavailable);
    assert.deepEqual(await start(), unavailable);
  }
});

function memoryStorage(entries = new Map<string, string>()) {
  return () => ({ getItem: (key: string) => entries.get(key) ?? null, setItem: (key: string, value: string) => { entries.set(key, value); } }) as Storage;
}
const minted = Date.UTC(2026, 10, 27, 1, 0);

test("the browser continues an attempt on a resubmit or a failed return for the same currency and surface", () => {
  const storage = memoryStorage();
  const page = {};
  const first = attemptIntent("GBP:pricing", false, page, storage, minted);
  assert.equal(checkoutIntent(first), first);
  assert.equal(attemptIntent("GBP:pricing", false, page, storage, minted + 1000), first);
  assert.equal(attemptIntent("GBP:pricing", true, {}, storage, minted + 1000), first);
  assert.notEqual(attemptIntent("GBP:pricing", false, {}, storage, minted + 1000), first);
  const usd = attemptIntent("USD:pricing", true, page, storage, minted);
  assert.notEqual(usd, first);
  assert.notEqual(attemptIntent("GBP:pricing", true, page, storage, minted), first);
});

test("an attempt older than 30 minutes mints a new intent and so a new Money key", async t => {
  assert.equal(attemptLifetime, 30 * 60_000);
  const storage = memoryStorage();
  const page = {};
  const first = attemptIntent("GBP:pricing", true, page, storage, minted);
  assert.equal(attemptIntent("GBP:pricing", true, {}, storage, minted + attemptLifetime - 1), first);
  assert.equal(attemptIntent("GBP:pricing", true, page, storage, minted + attemptLifetime - 1), first);
  const renewed = attemptIntent("GBP:pricing", true, {}, storage, minted + attemptLifetime);
  assert.notEqual(renewed, first);
  assert.notEqual(attemptIntent("GBP:pricing", false, page, storage, minted + attemptLifetime), first);
  // A clock moved back can't extend an attempt either.
  assert.notEqual(attemptIntent("GBP:pricing", true, {}, memoryStorage(new Map([["lockdocs.checkout.intent",
    JSON.stringify({ scope: "GBP:pricing", intent: first, minted: minted + 60_000 })]])), minted), first);

  const { creates, start } = fixture(t);
  await start([first]);
  await start([first]);
  await start([renewed]);
  assert.equal(creates[0].key, creates[1].key);
  assert.notEqual(creates[2].key, creates[0].key);
});

test("unavailable or stale browser storage still mints a valid intent that the page keeps", () => {
  const broken = () => { throw new DOMException("denied", "SecurityError"); };
  const page = {};
  const intent = attemptIntent("GBP:pricing", true, page, broken, minted);
  assert.equal(checkoutIntent(intent), intent);
  assert.equal(attemptIntent("GBP:pricing", true, page, broken, minted + 1000), intent);
  for (const saved of ["{not json", JSON.stringify({ scope: "GBP:pricing", intent: "x", minted }),
    JSON.stringify({ scope: "GBP:pricing", intent: "a".repeat(64), minted: "soon" }), JSON.stringify({ scope: "GBP:pricing", intent: "a".repeat(64) })]) {
    const fresh = attemptIntent("GBP:pricing", true, {}, memoryStorage(new Map([["lockdocs.checkout.intent", saved]])), minted);
    assert.equal(checkoutIntent(fresh), fresh);
    assert.notEqual(fresh, "a".repeat(64));
  }
});

test("failed checkout sets a scoped HttpOnly retry cookie for no-JS retries and clears on success", async t => {
  const { money } = fixture(t);
  const postCheckout = async (intent: string, currency = "GBP", extraCookie = "") => {
    const body = new FormData();
    body.set("currency", currency);
    body.set("entry_surface", "pricing");
    body.set("checkout_intent", intent);
    const headers = { origin: app, "CF-IPCountry": "US", cookie: "__Host-lockdocs-session=identity_org_session_fixture" + (extraCookie ? "; " + extraCookie : "") };
    return checkout(new Request(app + "/api/billing/checkout", { method: "POST", headers, body }));
  };
  money.reply = () => { throw new TypeError("timeout"); };
  const failed = await postCheckout(intentA, "GBP");
  assert.equal(failed.status, 303);
  const setCookie = failed.headers.get("set-cookie") ?? "";
  assert.match(setCookie, new RegExp("^" + checkoutRetryCookie + "=[^;]+; Max-Age=1800; Path=/; HttpOnly; Secure; SameSite=Lax$"));
  const cookiePair = setCookie.split(";", 1)[0];
  const reqWithCookie = new Request(app + "/pricing?currency=GBP&billing=unavailable", { headers: { cookie: cookiePair } });
  assert.equal(resolveCheckoutIntent(reqWithCookie, "usr_checkout_fixture", "en:GBP:pricing", true), intentA);
  assert.notEqual(resolveCheckoutIntent(reqWithCookie, "usr_checkout_fixture", "en:USD:pricing", true), intentA);
  assert.notEqual(resolveCheckoutIntent(reqWithCookie, "usr_checkout_fixture", "en:GBP:pricing", false), intentA);
  assert.notEqual(resolveCheckoutIntent(reqWithCookie, "usr_other_buyer", "en:GBP:pricing", true), intentA);
  money.reply = () => Response.json({ name: parent + "/checkout_sessions/chk_fixture", url: stripe });
  const ok = await postCheckout(intentA, "GBP", cookiePair);
  assert.equal(ok.status, 302);
  assert.match(ok.headers.get("set-cookie") ?? "", new RegExp("^" + checkoutRetryCookie + "=; Max-Age=0;"));
});
