import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { resolveEffectiveConsent, type SignalPrivacy } from "@sylphx/sdk/signal";
import { billingCurrencies, proPrice } from "./analytics-events";
import { signalRequestPrivacy } from "./signal-privacy";

export type BillingCurrency = (typeof billingCurrencies)[number];
export const offerPinCookieName = "lockdocs_offer_v1";
export const offerPinTtlSeconds = 7 * 24 * 60 * 60;
export type OfferVariant = "control" | "upgrade_proof";
export type OfferArm = OfferVariant | "holdout";

export type LiveOpsConfig = {
  baseUrl: string;
  serverKey: string;
  signingSalt: string;
};

export type VerifiedLiveOpsManifest = {
  product_slug: "lockdocs";
  manifest_version: number;
  currency: BillingCurrency;
  policy: string;
  workspace: string;
  arms: { arm_key: OfferVariant; weight_bps: number }[];
};

export type PinnedOffer = {
  seed: string;
  expiry: number;
  subjectId: string;
  manifestVersion: number;
  arm: OfferArm;
  currency: BillingCurrency;
};

export type OfferPresentationResult = {
  receipt?: string;
  variant: OfferVariant;
  manifestVersion: number | null;
  currency: BillingCurrency;

  setCookie?: string;
};

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);
const FRESH_TTL_MS = 30_000;
const FETCH_TIMEOUT_MS = 600;
const FUNNEL_TIMEOUT_MS = 750;
const PIN_PATTERN = /^([a-f0-9]{32})\.([0-9]{10})\.([1-9]\d{0,8})\.(control|upgrade_proof|holdout)\.([A-Z]{3})\.([A-Za-z0-9_-]{43})$/;

type ManifestCache = {
  key: string;
  manifest: VerifiedLiveOpsManifest;
  etag?: string;
  fetchedAtMs: number;
};

let manifestCache: ManifestCache | null = null;

export function resetLiveOpsManifestCacheForTest(): void {
  manifestCache = null;
}

export function isBillingCurrency(value: unknown): value is BillingCurrency {
  return typeof value === "string" && (billingCurrencies as readonly string[]).includes(value);
}

export function liveOpsConfig(env: Record<string, string | undefined> = process.env): LiveOpsConfig | null {
  const serverKey = env.GROWTH_LIVEOPS_SERVER_KEY?.trim();
  const signingSalt = env.GROWTH_LIVEOPS_SIGNING_SALT?.trim();
  if (!serverKey || !signingSalt) return null;
  const rawBase = env.GROWTH_LIVEOPS_BASE_URL?.trim() || "https://growth.sylphx.com";
  try {
    const parsed = new URL(rawBase);
    const allowedProtocol = parsed.protocol === "https:" || (parsed.protocol === "http:" && LOCAL_HOSTS.has(parsed.hostname));
    if (!allowedProtocol) return null;
    return { baseUrl: parsed.origin, serverKey, signingSalt };
  } catch {
    return null;
  }
}

function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(",")}}`;
}

export function signLiveOpsManifestPayload(manifest: unknown, signingSalt: string): string {
  return createHmac("sha256", signingSalt).update(canonicalJson(manifest)).digest("hex");
}

function safeHexEqual(a: string, b: string): boolean {
  if (!/^[a-f0-9]{64}$/i.test(a) || !/^[a-f0-9]{64}$/i.test(b)) return false;
  return timingSafeEqual(Buffer.from(a.toLowerCase(), "hex"), Buffer.from(b.toLowerCase(), "hex"));
}

function extractOfferArms(layers: unknown): { arm_key: OfferVariant; weight_bps: number }[] | null {
  if (!Array.isArray(layers)) return null;
  for (const layer of layers) {
    if (!layer || typeof layer !== "object" || layer.layer_id !== "pricing-offer") continue;
    const knobs = (layer as { knobs?: unknown }).knobs;
    if (!Array.isArray(knobs)) continue;
    for (const knob of knobs) {
      if (!knob || typeof knob !== "object") continue;
      const rec = knob as { knob_id?: unknown; arms?: unknown };
      if (rec.knob_id !== "pricing.offerEmphasis") continue;
      if (knob.active === false || knob.enabled === false || knob.kind !== "discrete_variant" || knob.default_variant !== "control" || !Array.isArray(rec.arms) || !rec.arms.length) return null;
      const parsed: { arm_key: OfferVariant; weight_bps: number }[] = [];
      for (const item of rec.arms) {
        if (!item || typeof item !== "object") return null;
        const armRec = item as { arm_key?: unknown; weight_bps?: unknown };
        if (armRec.arm_key !== "control" && armRec.arm_key !== "upgrade_proof") return null;
        if (typeof armRec.weight_bps !== "number" || !Number.isInteger(armRec.weight_bps) || armRec.weight_bps < 0) return null;
        parsed.push({ arm_key: armRec.arm_key, weight_bps: armRec.weight_bps });
      }
      return parsed.reduce((sum, arm) => sum + arm.weight_bps, 0) === 10_000 ? parsed : null;
    }
  }
  return null;
}

export function verifySignedManifest(rawBody: string, signingSalt: string): VerifiedLiveOpsManifest | null {
  try {
    const envelope = JSON.parse(rawBody) as { manifest?: unknown; signature?: unknown };
    if (!envelope || typeof envelope !== "object" || !envelope.manifest || typeof envelope.manifest !== "object") return null;
    if (typeof envelope.signature !== "string") return null;
    const expected = signLiveOpsManifestPayload(envelope.manifest, signingSalt);
    if (!safeHexEqual(envelope.signature, expected)) return null;
    const m = envelope.manifest as Record<string, unknown>;
    if (m.product_slug !== "lockdocs" || m.list_price_parity_locked !== true) return null;
    if (typeof m.manifest_version !== "number" || !Number.isSafeInteger(m.manifest_version) || m.manifest_version <= 0) return null;
    // Growth omits currency on signed_cache. This integration is USD-only.
    if (m.delivery_mode !== "signed_cache" || (m.currency !== undefined && m.currency !== "USD")) return null;
    const policy = m.global_holdout as Record<string, unknown>;
    if (Object.keys(policy).length !== 5 || policy.algorithm !== "growth.global.holdout.v1" || policy.policy_version !== 1 ||
        policy.cohort_id !== "permanent" || policy.holdout_bps !== m.holdout_bps || ![500, 1000].includes(Number(m.holdout_bps)) ||
        typeof m.holdout_bps !== "number" || typeof policy.workspace_id !== "string" ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(policy.workspace_id)) return null;
    const arms = extractOfferArms(m.layers);
    if (!arms || arms.length !== 2 || arms[0].arm_key === arms[1].arm_key || arms.some(a => !a.weight_bps)) return null;
    return { product_slug: "lockdocs", manifest_version: m.manifest_version, currency: "USD",
      workspace: policy.workspace_id, policy: canonicalJson(policy), arms };
  } catch {
    return null;
  }
}

function pinMac(signingSalt: string, payload: string): string {
  return createHmac("sha256", signingSalt).update(JSON.stringify(["lockdocs.liveops.pin.v2", payload])).digest("base64url");
}

export function subjectFromSeed(seed: string): string {
  return createHash("sha256").update(`lockdocs.liveops.v1|${seed}`).digest("hex");
}

function isSecureRequest(request: Request): boolean {
  try {
    const url = new URL(request.url);
    return url.protocol === "https:" || request.headers.get("x-forwarded-proto") === "https";
  } catch {
    return true;
  }
}

export function formatOfferPinCookie(
  request: Request,
  signingSalt: string,
  pin: { seed: string; expiry: number; manifestVersion: number; arm: OfferArm; currency: BillingCurrency },
  nowSec = Math.floor(Date.now() / 1000),
): string {
  const payload = [pin.seed, String(pin.expiry), String(pin.manifestVersion), pin.arm, pin.currency].join(".");
  const maxAge = Math.max(1, Math.min(offerPinTtlSeconds, pin.expiry - nowSec));
  const secure = isSecureRequest(request) ? "; Secure" : "";
  return `${offerPinCookieName}=${payload}.${pinMac(signingSalt, payload)}; Path=/; Max-Age=${maxAge}; HttpOnly; SameSite=Lax${secure}`;
}

export function clearOfferPinCookie(request: Request): string {
  const secure = isSecureRequest(request) ? "; Secure" : "";
  return `${offerPinCookieName}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax${secure}`;
}

export function hasOfferPinCookie(request: Request): boolean {
  const cookie = request.headers.get("cookie") ?? "";
  return cookie.split(";").some((entry) => entry.trim().startsWith(`${offerPinCookieName}=`));
}

export function readPinnedOffer(request: Request, signingSalt: string, nowSec = Math.floor(Date.now() / 1000)): PinnedOffer | null {
  const header = request.headers.get("cookie") ?? "";
  const matches = header.split(";").map((entry) => entry.trim()).filter((entry) => entry.startsWith(`${offerPinCookieName}=`));
  if (matches.length !== 1) return null;
  const raw = matches[0].slice(offerPinCookieName.length + 1);
  const parsed = PIN_PATTERN.exec(raw);
  if (!parsed) return null;
  const [, seed, expiryText, versionText, armText, currencyText, signed] = parsed;
  if (!isBillingCurrency(currencyText)) return null;
  const expiry = Number(expiryText);
  const remaining = expiry - nowSec;
  if (remaining <= 0 || remaining > offerPinTtlSeconds) return null;
  const payload = raw.slice(0, raw.length - signed.length - 1);
  const expected = pinMac(signingSalt, payload);
  if (signed.length !== expected.length || !timingSafeEqual(Buffer.from(signed), Buffer.from(expected))) return null;
  return {
    seed,
    expiry,
    subjectId: subjectFromSeed(seed),
    manifestVersion: Number(versionText),
    arm: armText as OfferArm,
    currency: currencyText,
  };
}

export function offerAnalyticsAllowed(request: Request, browserGrant: unknown, privacyOverride?: SignalPrivacy): boolean {
  if (browserGrant !== true) return false;
  const privacy = privacyOverride ? { ...privacyOverride, region: undefined } : { ...signalRequestPrivacy(request), region: undefined };
  if (privacy.storedChoice !== "granted" && privacy.storedChoice !== "analytics_only") return false;
  return resolveEffectiveConsent(privacy, request.headers).analytics_storage === "granted";
}

export async function fetchActiveManifest(
  config: LiveOpsConfig,
  send: typeof fetch = fetch,
  nowMs = Date.now(),
): Promise<VerifiedLiveOpsManifest | null> {
  const cacheKey = `${config.baseUrl}|${config.signingSalt}`;
  if (manifestCache && manifestCache.key === cacheKey && nowMs - manifestCache.fetchedAtMs < FRESH_TTL_MS) {
    return manifestCache.manifest;
  }
  const headers: Record<string, string> = {
    Authorization: `Bearer ${config.serverKey}`,
    Accept: "application/json",
  };
  if (manifestCache && manifestCache.key === cacheKey && manifestCache.etag) {
    headers["If-None-Match"] = manifestCache.etag;
  }
  try {
    const response = await send(`${config.baseUrl}/v1/liveops/runtime/manifest?mode=signed`, {
      method: "GET",
      headers,
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    if (response.status === 304 && manifestCache && manifestCache.key === cacheKey) {
      manifestCache = { ...manifestCache, fetchedAtMs: nowMs };
      return manifestCache.manifest;
    }
    if (response.ok) {
      const verified = verifySignedManifest(await response.text(), config.signingSalt);
      if (verified) {
        manifestCache = { key: cacheKey, manifest: verified, etag: response.headers.get("etag") ?? undefined, fetchedAtMs: nowMs };
        return verified;
      }
    }
  } catch {
    /* Growth unavailability must never delay or fail pricing/checkout */
  }
  return null;
}

function uuidv7(): string {
  const bytes = randomBytes(16);
  const now = BigInt(Date.now());
  bytes[0] = Number((now >> 40n) & 0xffn);
  bytes[1] = Number((now >> 32n) & 0xffn);
  bytes[2] = Number((now >> 24n) & 0xffn);
  bytes[3] = Number((now >> 16n) & 0xffn);
  bytes[4] = Number((now >> 8n) & 0xffn);
  bytes[5] = Number(now & 0xffn);
  bytes[6] = (bytes[6] & 0x0f) | 0x70;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const h = bytes.toString("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

// Growth SDK evaluate_subject: only Growth assigns. Its signature binds this
// subject, nonce, workspace and publication (including the exclusion verdict).
export async function assignedOffer(config: LiveOpsConfig, manifest: VerifiedLiveOpsManifest,
  subjectId: string, send: typeof fetch = fetch): Promise<OfferArm | null> {
  const query = { workspace_id: manifest.workspace, product_slug: manifest.product_slug,
    manifest_version: manifest.manifest_version, subject_id: subjectId, nonce: uuidv7(),
    region: null, locale: null, channel: null, event_attributes: null };
  try {
    const response = await send(config.baseUrl + "/v1/liveops/runtime/manifest", {
      method: "POST", redirect: "error", cache: "no-store", signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      headers: { Authorization: "Bearer " + config.serverKey, "Content-Type": "application/json" }, body: JSON.stringify(query),
    });
    if (!response.ok) return null;
    const { signature, ...decision } = await response.json();
    const expected = signLiveOpsManifestPayload(["growth.liveops.subject.v1", query, decision], config.signingSalt);
    const assignment = decision.assignments?.["pricing.offerEmphasis"];
    const arm = assignment?.arm_key;
    const held = decision.in_holdout;
    if (typeof signature !== "string" || !safeHexEqual(signature, expected) || decision.excluded !== false ||
        decision.product_slug !== manifest.product_slug || decision.manifest_version !== manifest.manifest_version ||
        decision.list_price_parity_locked !== true || decision.delivery_mode !== "signed_cache" ||
        canonicalJson(decision.global_holdout) !== manifest.policy || typeof held !== "boolean" ||
        decision.cohort !== (held ? "holdout" : "treatment") || (held && arm !== "control") ||
        !manifest.arms.some(a => a.arm_key === arm) || assignment.layer_id !== "pricing-offer" ||
        assignment.knob_id !== "pricing.offerEmphasis" || assignment.kind !== "discrete_variant" ||
        assignment.assigned_by !== (held ? "permanent_holdout" : "orthogonal_thompson") ||
        assignment.value !== arm || decision.knobs?.[assignment.knob_id] !== arm) return null;
    const result = held ? "holdout" : arm;
    // Emphasis-only arms carry no price. Never substitute a different price or entitlement.
    if (!Object.hasOwn(assignment.payload ?? {}, "offer_v1")) return result;
    const offer = assignment.payload.offer_v1;
    const price = offer?.pricing;
    const amount = Number(proPrice.unit_amounts[manifest.currency]);
    return offer?.sku === proPrice.key && offer.entitlement?.feature_key === proPrice.key &&
      offer.entitlement.tier === "pro" && offer.incentive?.kind === "none" && offer.cadence?.kind === "annual10x" &&
      typeof offer.slot_id === "string" && !!offer.slot_id.trim() &&
      Number.isSafeInteger(offer.cadence.monthly_equivalent_minor) && offer.cadence.monthly_equivalent_minor * 10 >= amount &&
      price?.price_key === proPrice.key && price.currency === manifest.currency && price.list_price_minor === amount &&
      price.due_now_minor === amount && price.renewal_price_minor === amount && [365, 366].includes(price.renewal_period_days) &&
      Number.isSafeInteger(price.hard_cogs_floor_minor) && price.hard_cogs_floor_minor > 0 && price.hard_cogs_floor_minor <= amount ? result : null;
  } catch {
    return null;
  }
}

// Growth safe_label accepts UUIDs, not raw 64-character subject hashes.
function exposureId(subject: string, version: number, currency: string): string {
  const hex = createHash("sha256").update(JSON.stringify([subject, version, currency])).digest("hex");
  return [hex.slice(0, 8), hex.slice(8, 12), "8" + hex.slice(13, 16), "a" + hex.slice(17, 20), hex.slice(20, 32)].join("-");
}

async function reportOfferExposure(
  config: LiveOpsConfig,
  pin: { subjectId: string; manifestVersion: number; arm: OfferArm; currency: BillingCurrency },
  send: typeof fetch,
): Promise<boolean> {
  try {
    const response = await send(`${config.baseUrl}/v1/liveops/runtime/funnel-events`, {
      method: "POST",
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(FUNNEL_TIMEOUT_MS),
      headers: { Authorization: `Bearer ${config.serverKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        subject_id: pin.subjectId,
        manifest_version: pin.manifestVersion,
        event_type: "pricing_view",
        surface: "pricing",
        idempotency_key: "pricing_offer:" + exposureId(pin.subjectId, pin.manifestVersion, pin.currency),
        metadata: { currency: pin.currency, plan: "pro", billing_period: "annual" },
      }),
    });
    if (!response.ok) return false;
    const event = await response.json();
    return event.accepted === true && !event.excluded && event.in_holdout === (pin.arm === "holdout") &&
      event.assignments?.["pricing.offerEmphasis"]?.arm_key === (pin.arm === "holdout" ? "control" : pin.arm);
  } catch {
    return false;
  }
}

type Options = { env?: Record<string, string | undefined>; send?: typeof fetch; nowMs?: number };

// Separate purposes: a legacy pin or a decision alone cannot credit checkout.
function receipt(config: LiveOpsConfig, pin: PinnedOffer, stage: "render" | "shown") {
  return createHmac("sha256", config.signingSalt).update(JSON.stringify([
    "lockdocs.offer.v1", stage, pin.subjectId, pin.expiry, pin.manifestVersion, pin.arm, pin.currency,
  ])).digest("hex");
}

export async function presentPricingOffer(
  request: Request, currency: BillingCurrency, analyticsGranted: unknown, options?: Options,
): Promise<OfferPresentationResult> {
  const fallback: OfferPresentationResult = { variant: "control", manifestVersion: null, currency };
  if (!offerAnalyticsAllowed(request, analyticsGranted)) {
    if (hasOfferPinCookie(request)) fallback.setCookie = clearOfferPinCookie(request);
    return fallback;
  }
  const config = liveOpsConfig(options?.env);
  if (!config || currency !== "USD") return fallback;
  const nowMs = options?.nowMs ?? Date.now();
  const nowSec = Math.floor(nowMs / 1000);
  const existing = readPinnedOffer(request, config.signingSalt, nowSec);
  if (!existing && hasOfferPinCookie(request)) return fallback;
  const manifest = await fetchActiveManifest(config, options?.send, nowMs);
  if (!manifest) return fallback;
  // Never rely on a legacy assignment or switch offers mid-journey.
  if (existing && (existing.currency !== currency || existing.manifestVersion !== manifest.manifest_version)) return fallback;
  const seed = existing?.seed ?? randomBytes(16).toString("hex");
  const subjectId = subjectFromSeed(seed);
  const arm = await assignedOffer(config, manifest, subjectId, options?.send);
  if (!arm || (existing && existing.arm !== arm)) return fallback;
  const pin = { seed, subjectId, expiry: existing?.expiry ?? nowSec + offerPinTtlSeconds,
    manifestVersion: manifest.manifest_version, arm, currency };
  return { variant: arm === "holdout" ? "control" : arm, manifestVersion: pin.manifestVersion, currency,
    receipt: receipt(config, pin, "render"), setCookie: formatOfferPinCookie(request, config.signingSalt, pin, nowSec) };
}

export async function acknowledgeOffer(request: Request, data: Record<string, unknown>, options?: Options) {
  const config = liveOpsConfig(options?.env);
  if (!config || !offerAnalyticsAllowed(request, data.analyticsGranted)) return null;
  const pin = readPinnedOffer(request, config.signingSalt, Math.floor((options?.nowMs ?? Date.now()) / 1000));
  if (!pin || pin.currency !== "USD" || data.currency !== pin.currency || pin.manifestVersion !== data.manifestVersion ||
      data.variant !== (pin.arm === "holdout" ? "control" : pin.arm) || typeof data.receipt !== "string" ||
      !safeHexEqual(data.receipt, receipt(config, pin, "render"))) return null;
  return await reportOfferExposure(config, pin, options?.send ?? fetch) ? receipt(config, pin, "shown") : null;
}

export function resolveCheckoutLiveOps(
  request: Request, privacy: SignalPrivacy, currency: string, shown: unknown, options?: Options,
): { subjectId: string; manifestVersion: string } | undefined {
  if (typeof shown !== "string" || currency !== "USD" || !offerAnalyticsAllowed(request, true, privacy)) return undefined;
  const config = liveOpsConfig(options?.env);
  if (!config) return undefined;
  const pin = readPinnedOffer(request, config.signingSalt, Math.floor((options?.nowMs ?? Date.now()) / 1000));
  if (!pin || pin.currency !== currency || !safeHexEqual(shown, receipt(config, pin, "shown"))) return undefined;
  return { subjectId: pin.subjectId, manifestVersion: String(pin.manifestVersion) };
}
