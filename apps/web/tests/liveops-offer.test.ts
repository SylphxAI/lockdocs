import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parse } from "smol-toml";
import { test } from "node:test";
import { liveOpsMetadata } from "../src/lib/liveops-metadata";
import {
  assignOfferArm,
  clearOfferPinCookie,
  formatOfferPinCookie,
  presentPricingOffer,
  readPinnedOffer,
  resetLiveOpsManifestCacheForTest,
  resolveCheckoutLiveOps,
  signLiveOpsManifestPayload,
  verifySignedManifest,
} from "../src/lib/liveops-offer";
import { signalChoiceCookie } from "../src/lib/signal-privacy";

const SALT = "fixture_lockdocs_salt_test_only";
const SERVER_KEY = "lvo_sk_lockdocs_fixture";
const ENV = {
  GROWTH_LIVEOPS_BASE_URL: "https://growth.fixture.invalid",
  GROWTH_LIVEOPS_SERVER_KEY: SERVER_KEY,
  GROWTH_LIVEOPS_SIGNING_SALT: SALT,
};

function signedEnvelope(version: number, overrides: Record<string, unknown> = {}): string {
  const manifest = {
    product_slug: "lockdocs",
    manifest_version: version,
    currency: "USD",
    holdout_bps: 1000,
    list_price_parity_locked: true,
    layers: [{
      layer_id: "pricing-offer",
      knobs: [{
        kind: "discrete_variant", default_variant: "control",
        knob_id: "pricing.offerEmphasis",
        arms: [
          { arm_key: "control", weight_bps: 5000 },
          { arm_key: "upgrade_proof", weight_bps: 5000 },
        ],
      }],
    }],
    ...overrides,
  };
  return JSON.stringify({ manifest, signature: signLiveOpsManifestPayload(manifest, SALT) });
}

function decision(subject: string, version: number, price = 12000) {
  const arm = assignOfferArm(verifySignedManifest(signedEnvelope(version), SALT)!, SALT, subject);
  const key = "lockdocs_pro_seat_year";
  const offer = {
    slot_id: "pricing", sku: key, entitlement: { feature_key: key, tier: "pro" },
    cadence: { kind: "annual10x", monthly_equivalent_minor: 1200 }, incentive: { kind: "none" },
    pricing: { currency: "USD", price_key: key, list_price_minor: price, due_now_minor: price,
      renewal_price_minor: price, renewal_period_days: 365, hard_cogs_floor_minor: 1 },
  };
  const data = {
    manifest_version: version, list_price_parity_locked: true, in_holdout: arm === "holdout",
    assignments: { "pricing.offerEmphasis": {
      layer_id: "pricing-offer", kind: "discrete_variant", arm_key: arm === "holdout" ? "control" : arm,
      payload: { offer_v1: offer },
    } },
  };
  return { ...data, signature: signLiveOpsManifestPayload(data, SALT) };
}

function extractCookiePair(setCookie: string | undefined): string {
  assert.ok(setCookie);
  return setCookie.split(";")[0];
}

test("verifySignedManifest rejects tampered signatures, wrong product slugs, and unlocked parity", () => {
  const ok = verifySignedManifest(signedEnvelope(3), SALT);
  assert.ok(ok);
  assert.equal(ok.manifest_version, 3);
  assert.equal(verifySignedManifest(signedEnvelope(3).replace("\"manifest_version\":3", "\"manifest_version\":4"), SALT), null);
  assert.equal(verifySignedManifest(signedEnvelope(3, { product_slug: "anymd" }), SALT), null);
  assert.equal(verifySignedManifest(signedEnvelope(3, { list_price_parity_locked: false }), SALT), null);
});

test("Lockdocs offer_v1 preserves exhibited version across manifest rollout and sign-in, and checks currency parity", async () => {
  resetLiveOpsManifestCacheForTest();
  let liveVersion = 3;
  const subjects: string[] = [];
  const exposures: Record<string, unknown>[] = [];
  const mockFetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    if (url.endsWith("/v1/liveops/runtime/manifest?mode=signed")) {
      return new Response(signedEnvelope(liveVersion), { status: 200 });
    }
    const subject = new URL(url).searchParams.get("subject_id");
    if (subject) {
      subjects.push(subject);
      return Response.json(decision(subject, liveVersion));
    }
    if (url.endsWith("/v1/liveops/runtime/funnel-events")) {
      exposures.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      return Response.json({ accepted: true, deduplicated: false, ...decision(subjects[0], liveVersion) });
    }
    throw new Error(`unexpected url: ${url}`);
  }) as typeof fetch;

  const t0 = 1_797_760_000_000;
  const firstReq = new Request("https://lockdocs.sylphx.com/api/billing/liveops-offer", {
    method: "POST",
    headers: { Cookie: `${signalChoiceCookie}=analytics_only` },
  });
  const first = await presentPricingOffer(firstReq, "USD", true, { env: ENV, send: mockFetch, nowMs: t0 });
  assert.equal(first.exposed, true);
  assert.equal(first.manifestVersion, 3);
  assert.equal(exposures.length, 1);
  const pinCookie = extractCookiePair(first.setCookie);

  // Manifest rolls v3 -> v4 before user returns after sign-in.
  liveVersion = 4;
  resetLiveOpsManifestCacheForTest();

  const returnReq = new Request("https://lockdocs.sylphx.com/api/billing/liveops-offer", {
    method: "POST",
    headers: { Cookie: `${signalChoiceCookie}=analytics_only; ${pinCookie}` },
  });
  const afterLogin = await presentPricingOffer(returnReq, "USD", true, { env: ENV, send: mockFetch, nowMs: t0 + 60_000 });
  assert.equal(afterLogin.exposed, true);
  assert.equal(afterLogin.manifestVersion, 3);
  assert.equal(afterLogin.reusedPin, true);
  assert.equal(exposures.length, 1);

  const checkoutReq = new Request("https://lockdocs.sylphx.com/api/billing/checkout", {
    method: "POST",
    headers: { Cookie: `${signalChoiceCookie}=analytics_only; ${pinCookie}` },
  });
  const resolvedUsd = resolveCheckoutLiveOps(checkoutReq, { storedChoice: "analytics_only" }, "USD", { env: ENV, nowSec: Math.floor((t0 + 60_000) / 1000) });
  assert.ok(resolvedUsd);
  assert.equal(resolvedUsd.manifestVersion, "3");
  assert.deepEqual(subjects, [resolvedUsd.subjectId]);
  assert.match(String(exposures[0].idempotency_key), /^pricing_offer:[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-a[0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.deepEqual(exposures[0], {
    subject_id: resolvedUsd.subjectId, manifest_version: 3, surface: "pricing", event_type: "pricing_view",
    idempotency_key: exposures[0].idempotency_key, metadata: { currency: "USD", plan: "pro", billing_period: "annual" },
  });
  assert.deepEqual(liveOpsMetadata({ servedLiveOps: resolvedUsd }, true), {
    liveops_product_slug: "lockdocs",
    liveops_subject_id: resolvedUsd.subjectId,
    liveops_manifest_version: "3",
  });
  assert.equal(resolveCheckoutLiveOps(checkoutReq, { storedChoice: "analytics_only" }, "EUR", { env: ENV, nowSec: Math.floor((t0 + 60_000) / 1000) }), undefined);
});

test("Lockdocs offer_v1 omits assignment and clears pin on rejected consent, GPC, or unexhibited checkout", async () => {
  resetLiveOpsManifestCacheForTest();
  let fetchCalls = 0;
  const countingFetch = (async () => { fetchCalls++; return new Response(signedEnvelope(3), { status: 200 }); }) as typeof fetch;
  const nowSec = 1_797_760_000;
  const validCookie = extractCookiePair(formatOfferPinCookie(
    new Request("https://lockdocs.sylphx.com/pricing"),
    SALT,
    { seed: "abcdef0123456789abcdef0123456789", expiry: nowSec + 3600, manifestVersion: 3, arm: "upgrade_proof", currency: "USD" },
    nowSec,
  ));

  const deniedReq = new Request("https://lockdocs.sylphx.com/api/billing/liveops-offer", {
    method: "POST",
    headers: { Cookie: `${signalChoiceCookie}=denied; ${validCookie}` },
  });
  const denied = await presentPricingOffer(deniedReq, "USD", true, { env: ENV, send: countingFetch, nowMs: nowSec * 1000 });
  assert.equal(denied.exposed, false);
  assert.equal(denied.setCookie, clearOfferPinCookie(deniedReq));
  assert.equal(resolveCheckoutLiveOps(deniedReq, { storedChoice: "denied" }, "USD", { env: ENV, nowSec }), undefined);

  const gpcReq = new Request("https://lockdocs.sylphx.com/api/billing/liveops-offer", {
    method: "POST",
    headers: { Cookie: `${signalChoiceCookie}=granted; ${validCookie}`, "Sec-GPC": "1" },
  });
  const gpc = await presentPricingOffer(gpcReq, "USD", true, { env: ENV, send: countingFetch, nowMs: nowSec * 1000 });
  assert.equal(gpc.exposed, false);
  assert.equal(gpc.setCookie, clearOfferPinCookie(gpcReq));
  assert.equal(resolveCheckoutLiveOps(gpcReq, { storedChoice: "granted" }, "USD", { env: ENV, nowSec }), undefined);
  assert.equal(fetchCalls, 0);

  const unexhibitedReq = new Request("https://lockdocs.sylphx.com/api/billing/checkout", {
    method: "POST",
    headers: { Cookie: `${signalChoiceCookie}=granted` },
  });
  assert.equal(resolveCheckoutLiveOps(unexhibitedReq, { storedChoice: "granted" }, "USD", { env: ENV, nowSec }), undefined);
  assert.equal(readPinnedOffer(new Request("https://lockdocs.sylphx.com/", { headers: { Cookie: `${validCookie}X` } }), SALT, nowSec), null);
});

test("failed refresh or exposure cannot create a new checkout pin", async () => {
  const request = new Request("https://lockdocs.sylphx.com/api/billing/liveops-offer", {
    headers: { Cookie: signalChoiceCookie + "=analytics_only" },
  });
  for (const failure of ["unsigned", "invalid", "manifest timeout", "bad decision", "price mismatch", "event timeout", "event rejected", "event excluded"]) {
    resetLiveOpsManifestCacheForTest();
    let events = 0;
    const send = (async (url: unknown, init?: RequestInit) => {
      const subject = new URL(String(url)).searchParams.get("subject_id");
      if (subject) {
        const data = decision(subject, events ? 4 : 3, events && failure === "price mismatch" ? 11999 : 12000);
        if (events && failure === "bad decision") data.signature = "";
        return Response.json(data);
      }
      if (init?.method === "POST") {
        events++;
        const data = decision(JSON.parse(String(init.body)).subject_id, events === 1 ? 3 : 4);
        if (events === 1) return Response.json({ ...data, accepted: true });
        if (failure === "event excluded") return Response.json({ ...data, accepted: true, excluded: true });
        if (failure === "event timeout") throw new DOMException("timeout", "TimeoutError");
        return new Response(null, { status: 503 });
      }
      if (events === 0) return new Response(signedEnvelope(3));
      if (failure === "manifest timeout") throw new DOMException("timeout", "TimeoutError");
      const envelope = JSON.parse(signedEnvelope(4));
      if (failure === "unsigned") delete envelope.signature;
      if (failure === "invalid") envelope.signature = "0".repeat(64);
      return Response.json(envelope);
    }) as typeof fetch;
    const first = await presentPricingOffer(request, "USD", true, { env: ENV, send, nowMs: 100_000 });
    assert.ok(first.setCookie);
    // A different visitor arrives after freshness expires but within the old stale window.
    const result = await presentPricingOffer(request, "USD", true, { env: ENV, send, nowMs: 140_000 });
    assert.deepEqual(result, {
      exposed: false, variant: "control", manifestVersion: null, currency: "USD", reusedPin: false,
    }, failure);
    assert.equal(events, failure.startsWith("event") ? 2 : 1, failure);
  }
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

test("missing either LiveOps credential keeps consenting requests on control without network calls", async () => {
  const request = new Request("https://lockdocs.sylphx.com/api/billing/liveops-offer", {
    method: "POST",
    headers: { Cookie: signalChoiceCookie + "=analytics_only" },
  });
  let calls = 0;
  const send = async () => { calls++; return new Response(null, { status: 503 }); };
  for (const env of [{}, { GROWTH_LIVEOPS_SIGNING_SALT: SALT }, { GROWTH_LIVEOPS_SERVER_KEY: SERVER_KEY }]) {
    assert.deepEqual(await presentPricingOffer(request, "USD", true, { env, send }), {
      exposed: false, variant: "control", manifestVersion: null, currency: "USD", reusedPin: false,
    });
  }
  assert.equal(calls, 0);
});
