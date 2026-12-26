import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parse } from "smol-toml";
import { test, type TestContext } from "node:test";
import { liveOpsMetadata } from "../src/lib/liveops-metadata";
import {
  acknowledgeOffer,
  type OfferArm,
  clearOfferPinCookie,
  formatOfferPinCookie,
  presentPricingOffer,
  readPinnedOffer,
  resetLiveOpsManifestCacheForTest,
  offerPinTtlSeconds,
  resolveCheckoutLiveOps,
  signLiveOpsManifestPayload,
  verifySignedManifest,
} from "../src/lib/liveops-offer";
import { signalChoiceCookie } from "../src/lib/signal-privacy";
import { type LoopbackReply, startLoopbackServer } from "./support/loopback-http";

const SALT = "fixture_lockdocs_salt_test_only";
const SERVER_KEY = "lvo_sk_lockdocs_fixture";
const ENV = {
  GROWTH_LIVEOPS_BASE_URL: "https://growth.fixture.invalid",
  GROWTH_LIVEOPS_SERVER_KEY: SERVER_KEY,
  GROWTH_LIVEOPS_SIGNING_SALT: SALT,
};

const NOW = 1_797_760_000_000;
const NOW_SEC = NOW / 1000;
const KNOB = "pricing.offerEmphasis";
const POLICY = {
  algorithm: "growth.global.holdout.v1", policy_version: 1, cohort_id: "permanent",
  workspace_id: "01995123-0000-7000-8000-0123456789ab", holdout_bps: 1000,
};
const PUBLICATION = {
  product_slug: "lockdocs", manifest_version: 3, delivery_mode: "signed_cache",
  global_holdout: POLICY, list_price_parity_locked: true,
};
const FALLBACK = { variant: "control", manifestVersion: null, currency: "USD" };
const PRIVACY = { storedChoice: "analytics_only" } as const;

function signedEnvelope(overrides: Record<string, unknown> = {}) {
  const manifest = {
    ...PUBLICATION,
    holdout_bps: POLICY.holdout_bps,
    layers: [{
      layer_id: "pricing-offer",
      knobs: [{
        kind: "discrete_variant", default_variant: "control", knob_id: KNOB,
        arms: [
          { arm_key: "control", weight_bps: 5000 },
          { arm_key: "upgrade_proof", weight_bps: 5000 },
        ],
      }],
    }],
    ...overrides,
  };
  return { manifest, signature: signLiveOpsManifestPayload(manifest, SALT) };
}

function decision(arm: OfferArm, payload?: unknown) {
  const held = arm === "holdout";
  const value = held ? "control" : arm;
  return {
    ...PUBLICATION, version: 3, evaluated_at_ms: NOW, excluded: false,
    in_holdout: held, cohort: held ? "holdout" : "treatment", knobs: { [KNOB]: value },
    assignments: { [KNOB]: {
      layer_id: "pricing-offer", knob_id: KNOB, kind: "discrete_variant", arm_key: value, value,
      assigned_by: held ? "permanent_holdout" : "orthogonal_thompson", payload,
    } },
  };
}

type Query = { subject_id: string; nonce: string; workspace_id: string; manifest_version: number };
function signedDecision(query: Query, result: object): LoopbackReply {
  const signature = signLiveOpsManifestPayload(["growth.liveops.subject.v1", query, result], SALT);
  return { body: { ...result, signature } };
}

async function growth(t: TestContext, arm: OfferArm, replies: {
  manifest?: () => LoopbackReply;
  evaluate?: (query: Query) => LoopbackReply;
  event?: () => LoopbackReply;
} = {}) {
  resetLiveOpsManifestCacheForTest();
  const queries: Query[] = [];
  const events: Record<string, unknown>[] = [];
  const calls: string[] = [];
  const server = await startLoopbackServer((req) => {
    const route = `${req.method} ${req.path}${req.search}`;
    calls.push(route);
    switch (route) {
      case "GET /v1/liveops/runtime/manifest?mode=signed":
        return replies.manifest?.() ?? { body: signedEnvelope() };
      case "POST /v1/liveops/runtime/manifest": {
        const query: Query = JSON.parse(req.body);
        queries.push(query);
        return replies.evaluate?.(query) ?? signedDecision(query, decision(arm));
      }
      case "POST /v1/liveops/runtime/funnel-events":
        events.push(JSON.parse(req.body));
        return replies.event?.() ?? { body: { ...decision(arm), accepted: true, deduplicated: events.length > 1 } };
      default:
        return { status: 500, body: { error: "Unexpected Growth request" } };
    }
  });
  t.after(() => server.close());
  return { options: { env: { ...ENV, GROWTH_LIVEOPS_BASE_URL: server.url }, nowMs: NOW }, calls, queries, events };
}

function request(pin = "", choice = "analytics_only", gpc = false) {
  const cookie = [choice && `${signalChoiceCookie}=${choice}`, pin].filter(Boolean).join("; ");
  return new Request("https://lockdocs.sylphx.com/api/billing/liveops-offer", {
    method: "POST", headers: { Cookie: cookie, ...(gpc && { "Sec-GPC": "1" }) },
  });
}

async function render(options: Awaited<ReturnType<typeof growth>>["options"]) {
  const { setCookie, ...result } = await presentPricingOffer(request(), "USD", true, options);
  assert.ok(setCookie && result.receipt);
  const cookie = setCookie.split(";")[0];
  const req = request(cookie);
  const pin = readPinnedOffer(req, SALT, NOW_SEC);
  assert.ok(pin);
  return { cookie, req, pin, data: { ...result, analyticsGranted: true } };
}

test("signed cache accepts omitted USD currency and rejects tampering or invalid scope, policy and parity", () => {
  const verify = (envelope: unknown) => verifySignedManifest(JSON.stringify(envelope), SALT);
  const valid = signedEnvelope();
  assert.equal(verify(valid)?.currency, "USD");
  assert.equal(verify(valid)?.workspace, POLICY.workspace_id);
  assert.equal(verify({ ...valid, manifest: { ...valid.manifest, manifest_version: 4 } }), null);
  for (const change of [
    { product_slug: "anymd" }, { list_price_parity_locked: false }, { currency: "EUR" },
    { delivery_mode: "remote" }, { global_holdout: undefined }, { holdout_bps: 500 },
    { global_holdout: { ...POLICY, cohort_id: "temporary" } }, { layers: [] },
  ]) assert.equal(verify(signedEnvelope(change)), null, JSON.stringify(change));
});

for (const arm of ["control", "upgrade_proof", "holdout"] as const) {
  test(`Growth ${arm}: signed evaluation, acknowledged exposure and checkout credit`, async (t) => {
    const { options, queries, events } = await growth(t, arm);
    const { req, pin, data } = await render(options);
    assert.equal(pin.arm, arm);
    assert.equal(data.variant, arm === "holdout" ? "control" : arm);
    assert.equal(data.manifestVersion, 3);
    assert.equal(data.currency, "USD");
    assert.match(queries[0].nonce, /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    assert.deepEqual(queries, [{
      workspace_id: POLICY.workspace_id, product_slug: "lockdocs", manifest_version: 3,
      subject_id: pin.subjectId, nonce: queries[0].nonce, region: null, locale: null, channel: null, event_attributes: null,
    }]);
    assert.equal(events.length, 0);
    for (const receipt of [undefined, data.receipt]) {
      assert.equal(resolveCheckoutLiveOps(req, PRIVACY, "USD", receipt, options), undefined);
    }
    const shown = await acknowledgeOffer(req, data, options);
    assert.ok(shown && shown !== data.receipt);
    assert.match(String(events[0].idempotency_key), /^pricing_offer:[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-a[0-9a-f]{3}-[0-9a-f]{12}$/);
    assert.deepEqual(events, [{
      subject_id: pin.subjectId, manifest_version: 3, surface: "pricing", event_type: "pricing_view",
      idempotency_key: events[0].idempotency_key, metadata: { currency: "USD", plan: "pro", billing_period: "annual" },
    }]);
    assert.equal(await acknowledgeOffer(req, data, options), shown);
    assert.deepEqual(events[1], events[0]);
    const servedLiveOps = resolveCheckoutLiveOps(req, PRIVACY, "USD", shown, options);
    assert.deepEqual(servedLiveOps, { subjectId: pin.subjectId, manifestVersion: "3" });
    assert.deepEqual(liveOpsMetadata({ servedLiveOps }, true), {
      liveops_product_slug: "lockdocs", liveops_subject_id: pin.subjectId, liveops_manifest_version: "3",
    });
    assert.deepEqual(liveOpsMetadata({ servedLiveOps }, false), {});
    assert.equal(resolveCheckoutLiveOps(req, PRIVACY, "EUR", shown, options), undefined);
  });
}

test("a matching pin keeps its subject and expiry but needs a fresh Growth challenge", async (t) => {
  const { options, queries } = await growth(t, "upgrade_proof");
  const { req, pin } = await render(options);
  const next = await presentPricingOffer(req, "USD", true, { ...options, nowMs: NOW + 1000 });
  assert.ok(next.receipt);
  assert.equal(queries.length, 2);
  assert.equal(queries[1].subject_id, pin.subjectId);
  assert.notEqual(queries[1].nonce, queries[0].nonce);
  if (next.setCookie) assert.deepEqual(readPinnedOffer(request(next.setCookie.split(";")[0]), SALT, NOW_SEC + 1), pin);
});

for (const change of [{ manifestVersion: 2 }, { currency: "EUR" }, { arm: "control" }, { arm: "holdout" }] as const) {
  test(`existing v2 pin mismatch ${JSON.stringify(change)} cannot be reassigned or receive a receipt`, async (t) => {
    const { options, events } = await growth(t, "upgrade_proof");
    const cookie = formatOfferPinCookie(request(), SALT, {
      seed: "abcdef0123456789abcdef0123456789", expiry: NOW_SEC + 3600,
      manifestVersion: 3, arm: "upgrade_proof", currency: "USD", ...change,
    }, NOW_SEC).split(";")[0];
    const req = request(cookie);
    assert.ok(readPinnedOffer(req, SALT, NOW_SEC));
    const result = await presentPricingOffer(req, "USD", true, options);
    assert.ok(!result.receipt, "A mismatched pin must not receive a render receipt");
    assert.deepEqual(result, FALLBACK);
    assert.equal(events.length, 0);
  });
}

test("invalid, excluded, replayed or inconsistent subject decisions fail closed", async (t) => {
  const valid = decision("upgrade_proof");
  const assignment = valid.assignments[KNOB];
  const invalid = {
    excluded: { excluded: true }, missingVerdict: { excluded: undefined }, wrongProduct: { product_slug: "anymd" },
    wrongVersion: { manifest_version: 4 }, parity: { list_price_parity_locked: false },
    wrongPolicy: { global_holdout: { ...POLICY, workspace_id: "01995123-0000-7000-8000-0123456789ac" } },
    wrongMode: { delivery_mode: "remote" }, wrongCohort: { cohort: "holdout" },
    wrongKnob: { knobs: { [KNOB]: "control" } }, missingAssignment: { assignments: {} },
    wrongSource: { assignments: { [KNOB]: { ...assignment, assigned_by: "permanent_holdout" } } },
    wrongLayer: { assignments: { [KNOB]: { ...assignment, layer_id: "other" } } },
    wrongValue: { assignments: { [KNOB]: { ...assignment, value: "control" } } },
    heldTreatment: { in_holdout: true, cohort: "holdout", assignments: { [KNOB]: { ...assignment, assigned_by: "permanent_holdout" } } },
  };
  const cases: Record<string, (query: Query) => LoopbackReply> = {
    unsigned: () => ({ body: valid }),
    tampered: () => ({ body: { ...valid, signature: "0".repeat(64) } }),
    wrongSubject: q => signedDecision({ ...q, subject_id: "0".repeat(64) }, valid),
    wrongNonce: q => signedDecision({ ...q, nonce: "01995123-0000-7000-8000-0123456789ad" }, valid),
    timeout: () => ({ hang: true }),
  };
  for (const [name, change] of Object.entries(invalid)) cases[name] = q => signedDecision(q, { ...valid, ...change });
  for (const [name, evaluate] of Object.entries(cases)) {
    const { options, queries, events } = await growth(t, "upgrade_proof", { evaluate });
    assert.deepEqual(await presentPricingOffer(request(), "USD", true, options), FALLBACK, name);
    assert.equal(queries.length, 1, name);
    assert.equal(events.length, 0, name);
  }
});

test("optional offer_v1 must match the annual Pro entitlement, currency and catalogue prices", async (t) => {
  const key = "lockdocs_pro_seat_year";
  const offer = {
    slot_id: "pricing", sku: key, entitlement: { feature_key: key, tier: "pro" },
    cadence: { kind: "annual10x", monthly_equivalent_minor: 1200 }, incentive: { kind: "none" },
    pricing: { currency: "USD", price_key: key, list_price_minor: 12000, due_now_minor: 12000,
      renewal_price_minor: 12000, renewal_period_days: 365, hard_cogs_floor_minor: 1 },
  };
  const present = async (offer_v1: unknown) => {
    const { options } = await growth(t, "upgrade_proof", {
      evaluate: q => signedDecision(q, decision("upgrade_proof", { offer_v1 })),
    });
    return presentPricingOffer(request(), "USD", true, options);
  };
  assert.ok((await present(offer)).receipt);
  for (const change of [
    { currency: "EUR" }, { price_key: "other" }, { list_price_minor: 11999 }, { due_now_minor: 11999 },
    { renewal_price_minor: 12001 }, { renewal_period_days: 30 }, { hard_cogs_floor_minor: 12001 },
  ]) assert.deepEqual(await present({ ...offer, pricing: { ...offer.pricing, ...change } }), FALLBACK);
  for (const change of [
    { sku: "other" }, { entitlement: { ...offer.entitlement, tier: "free" } }, { incentive: { kind: "discount" } },
    { cadence: { ...offer.cadence, monthly_equivalent_minor: 1199 } },
  ]) assert.deepEqual(await present({ ...offer, ...change }), FALLBACK);
  assert.deepEqual(await present(null), FALLBACK);
});

test("a failed manifest refresh cannot use a stale publication to evaluate a new visitor", async (t) => {
  for (const failure of ["unsigned", "invalid", "timeout"]) {
    let loads = 0;
    const { options, queries } = await growth(t, "control", { manifest: () => {
      if (++loads === 1) return { body: signedEnvelope() };
      if (failure === "timeout") return { hang: true };
      return { body: { ...signedEnvelope(), signature: failure === "unsigned" ? undefined : "0".repeat(64) } };
    } });
    await render(options);
    assert.deepEqual(await presentPricingOffer(request(), "USD", true, { ...options, nowMs: NOW + 40_000 }), FALLBACK);
    assert.equal(loads, 2);
    assert.equal(queries.length, 1);
  }
});

test("receipt stages are bound to a single valid, unexpired pin and the rendered fields", async (t) => {
  const { options, events } = await growth(t, "upgrade_proof");
  const { req, data, cookie, pin } = await render(options);
  const other = await render(options);
  const shown = await acknowledgeOffer(req, data, options);
  assert.ok(shown);
  for (const change of [
    { receipt: undefined }, { receipt: shown }, { receipt: other.data.receipt }, { receipt: "0".repeat(64) },
    { variant: "control" }, { currency: "EUR" }, { manifestVersion: 4 }, { analyticsGranted: false },
  ]) assert.equal(await acknowledgeOffer(req, { ...data, ...change }, options), null);
  for (const invalid of [request(), other.req, request(`${cookie}; ${cookie}`), request(`${cookie}X`)]) {
    assert.equal(await acknowledgeOffer(invalid, data, options), null);
    assert.equal(resolveCheckoutLiveOps(invalid, PRIVACY, "USD", shown, options), undefined);
  }
  assert.equal(pin.expiry, NOW_SEC + offerPinTtlSeconds);
  const expired = { ...options, nowMs: pin.expiry * 1000 };
  assert.equal(await acknowledgeOffer(req, data, expired), null);
  assert.equal(resolveCheckoutLiveOps(req, PRIVACY, "USD", shown, expired), undefined);
  assert.equal(events.length, 1);
});

test("unconfirmed, excluded or mismatched exposure never issues a shown receipt", async (t) => {
  for (const failure of ["timeout", "unavailable", "rejected", "excluded", "arm", "cohort"]) {
    const { options, events } = await growth(t, "control", { event: () => {
      if (failure === "timeout") return { hang: true };
      if (failure === "unavailable") return { status: 503 };
      const arm = failure === "cohort" ? "holdout" : failure === "arm" ? "upgrade_proof" : "control";
      return { body: { ...decision(arm), accepted: failure !== "rejected", excluded: failure === "excluded" } };
    } });
    const { req, data } = await render(options);
    assert.equal(await acknowledgeOffer(req, data, options), null, failure);
    assert.equal(events.length, 1);
    assert.equal(resolveCheckoutLiveOps(req, PRIVACY, "USD", data.receipt, options), undefined);
  }
});

test("consent or GPC veto clears the pin and blocks evaluation, exposure and checkout credit", async (t) => {
  const { options, calls } = await growth(t, "control");
  const { req, cookie, data } = await render(options);
  const shown = await acknowledgeOffer(req, data, options);
  assert.ok(shown);
  const count = calls.length;
  for (const [blocked, storedChoice] of [
    [request(cookie, "denied"), "denied"], [request(cookie, ""), undefined], [request(cookie, "granted", true), "granted"],
  ] as const) {
    assert.deepEqual(await presentPricingOffer(blocked, "USD", true, options), { ...FALLBACK, setCookie: clearOfferPinCookie(blocked) });
    assert.equal(await acknowledgeOffer(blocked, data, options), null);
    assert.equal(resolveCheckoutLiveOps(blocked, { storedChoice }, "USD", shown, options), undefined);
  }
  assert.deepEqual(await presentPricingOffer(req, "USD", false, options), { ...FALLBACK, setCookie: clearOfferPinCookie(req) });
  assert.deepEqual(await presentPricingOffer(req, "EUR", true, options), { ...FALLBACK, currency: "EUR" });
  assert.deepEqual(await presentPricingOffer(request(`${cookie}X`), "USD", true, options), FALLBACK);
  assert.equal(calls.length, count);
});

test("strict web isolation passes LiveOps reader keys without requiring Hosting bindings", () => {
  const blueprint = parse(readFileSync(new URL("../../../sylphx.toml", import.meta.url), "utf8"));
  const services = blueprint.services as Array<{ name: string; env_isolation: string; env: string[] }>;
  const web = services.find((service) => service.name === "web");
  assert.equal(web?.env_isolation, "strict");
  const reader = readFileSync(new URL("../src/lib/liveops-offer.ts", import.meta.url), "utf8");
  const keys = new Set(Array.from(reader.matchAll(/env[.](GROWTH_LIVEOPS_[A-Z_]+)/g), ([, key]) => key));
  assert.deepEqual(keys, new Set(Object.keys(ENV)));
  assert.deepEqual(new Set(web?.env.filter((key) => key.startsWith("GROWTH_LIVEOPS_"))), keys);
  for (const key of keys) assert.equal(Object.hasOwn(blueprint.env as object, key), false, key);
});

test("missing either LiveOps credential keeps consenting requests on control without network calls", async (t) => {
  const { options, calls } = await growth(t, "control");
  for (const env of [{}, { GROWTH_LIVEOPS_SIGNING_SALT: SALT }, { GROWTH_LIVEOPS_SERVER_KEY: SERVER_KEY }]) {
    assert.deepEqual(await presentPricingOffer(request(), "USD", true, { ...options, env }), FALLBACK);
  }
  assert.equal(calls.length, 0);
});
