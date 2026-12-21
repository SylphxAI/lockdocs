import assert from "node:assert/strict";
import { test } from "node:test";
import { liveOpsMetadata } from "../src/lib/liveops-metadata";
import {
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
  const exposures: Record<string, unknown>[] = [];
  const mockFetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    if (url.endsWith("/v1/liveops/runtime/manifest?mode=signed")) {
      return new Response(signedEnvelope(liveVersion), { status: 200 });
    }
    if (url.endsWith("/v1/liveops/runtime/funnel-events")) {
      exposures.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      return new Response("{}", { status: 200 });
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
  for (const failure of ["unsigned", "invalid", "manifest timeout", "event timeout", "event rejected"]) {
    resetLiveOpsManifestCacheForTest();
    let events = 0;
    const send = (async (_url: unknown, init?: RequestInit) => {
      if (init?.method === "POST") {
        events++;
        if (events === 1) return new Response("{}");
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
