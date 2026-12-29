import { isLocale, isPricingPath, pagePath, type Locale } from "./locales";
import catalogue from "../../../../config/money-catalogue.json";
import { createHash } from "node:crypto";
import {
  appOrigin, authConfigured, getSession, httpsOrigin, isVerifiedSession, moneyAccessToken,
  privateJson, privateRedirect, providerFetch, sameOrigin, type Session,
} from "./auth";
import { parseSignalAttribution, bindCheckoutAttribution, resolveEffectiveConsent, type SignalAttribution } from "@sylphx/sdk/signal";
import { liveOpsMetadata } from "./liveops-metadata";
import { clearOfferPinCookie, hasOfferPinCookie, resolveCheckoutLiveOps } from "./liveops-offer";
import { signalRequestPrivacy } from "./signal-privacy";
import { canonicalOrigin } from "./indexing";
import { measurementId, signalConfig } from "./analytics-config";
import { signalCheckoutStarted } from "./signal-server";
import { knownCheckoutSurface, previewSurface, pricingCheckoutSurface, proPrice, type CheckoutSurface } from "./analytics-events";
import { pricingPath, signInHref } from "./auth-entry";
import { currencyCodePattern, liveCheckoutSessionId } from "./google-ads";
import { checkoutIntent, checkoutIntentField, checkoutRetryCookie, mintCheckoutIntent, parseRetryCookie, retryCookieMaxAge, serializeRetryCookie } from "./checkout-intent";
import { lmCurrencyDecDiv, lmEntitlementStatus, lmIsMoneyParent, lmIsParentSegment, lmPageTokenLenOk, lmSeatsValid, lmTermsLenOk, lmTokenLenOk } from "./lockdocs-money.generated";

const feature = "lockdocs_pro_seat_year";
const product = catalogue.spec.products.find((item) => item.key === feature);
const price = proPrice.key === feature ? proPrice : undefined;
const tokenProduct = product?.licence.token_product;

function config() {
  const base = httpsOrigin(process.env.SYLPHX_MONEY_URL);
  const origin = appOrigin();
  const parent = process.env.SYLPHX_MONEY_PARENT;
  const key = process.env.SYLPHX_PUBLISHABLE_KEY;
  if (!origin || !base || !key || !parent || !lmIsMoneyParent(parent)) return null;
  return { base, origin, parent, key };
}

type MoneyConfig = NonNullable<ReturnType<typeof config>>;

function checkoutConfig() {
  const cfg = config();
  const secret = process.env.SYLPHX_MONEY_API_KEY;
  const termsText = process.env.LOCKDOCS_CCR_TERMS_TEXT?.trim();
  const termsVersion = process.env.LOCKDOCS_CCR_TERMS_VERSION?.trim();
  if (!cfg || !secret || !price || !termsText || !termsVersion ||
    !lmTermsLenOk(Array.from(termsText).length, Array.from(termsVersion).length) || !authConfigured()) return null;
  return { ...cfg, price, secret, termsText, termsVersion };
}

/** Indicates configuration, not whether Money or the payment processor is reachable. */
export function billingConfigured() {
  return checkoutConfig() !== null;
}

function resource(cfg: MoneyConfig, operation: string, endUser = true) {
  return new URL((endUser ? "/v1/money/" : "/v1/") + cfg.parent + "/" + operation, cfg.base);
}

async function endUserHeaders(cfg: MoneyConfig, session: Session) {
  const token = await moneyAccessToken(session);
  return token ? { authorization: "Bearer " + token, "x-sylphx-key": cfg.key, accept: "application/json" } : null;
}

// Money replays a create for the same key. Scope it to this product, plan, buyer and request, so a reused
// intent can't return another buyer's or currency's session, and hash it so the key carries no raw identifier.
function retryScopeHash(subject: string, scope: string) {
  return createHash("sha256").update(JSON.stringify([subject, scope])).digest("hex").slice(0, 32);
}

export function resolveCheckoutIntent(request: Request, subject: string, scope: string, retry: boolean, now = Date.now()): string {
  if (retry) {
    const saved = parseRetryCookie(request.headers.get("cookie") ?? "", retryScopeHash(subject, scope), now);
    if (saved) return saved;
  }
  return mintCheckoutIntent();
}

function retryCookieHeader(value: string, maxAge: number) {
  return `${checkoutRetryCookie}=${value}; Max-Age=${maxAge}; Path=/; HttpOnly; Secure; SameSite=Lax`;
}

function checkoutKey(plan: string, subject: string, currency: string, surface: string, intent: string) {
  return "lockdocs-" + plan + "-" + createHash("sha256").update(JSON.stringify([subject, currency, surface, intent])).digest("hex");
}

function stripeUrl(url: unknown, host: "checkout.stripe.com" | "billing.stripe.com") {
  if (typeof url !== "string") return null;
  try {
    const location = new URL(url);
    return location.origin === "https://" + host && !location.username && !location.password ? location : null;
  } catch {
    return null;
  }
}

export async function checkout(request: Request) {
  const cfg = checkoutConfig();
  if (!cfg) return privateJson({ error: "billing_unavailable" }, 503);
  if (!sameOrigin(request, cfg.origin)) return privateJson({ error: "invalid_origin" }, 403);
  const session = await getSession(request);
  if (!session && !request.body) return privateRedirect(new URL(signInHref("/pricing"), cfg.origin));
  const contentType = request.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase();
  if (contentType !== "application/x-www-form-urlencoded" && contentType !== "multipart/form-data") {
    return privateJson({ error: "invalid_currency" }, 400);
  }
  let explicitLocale = false;
  let locale: Locale = "en";
  let currency: FormDataEntryValue | null;
  let surface: CheckoutSurface = pricingCheckoutSurface;
  const ga = measurementId();
  const signalEnabled = signalConfig() !== null;
  const privacy = signalRequestPrivacy(request);
  privacy.region = undefined; // Never infer a grant from a country.
  let attribution: SignalAttribution | undefined;
  let shown: unknown;
  let intent: string | undefined;
  try {
    const form = await request.formData();
    if (form.getAll("offer_shown").length === 1) shown = form.get("offer_shown");
    const selected = form.getAll("locale");
    if (selected.length === 1 && isLocale(selected[0])) { locale = selected[0]; explicitLocale = true; }
    currency = form.getAll("currency").length === 1 ? form.get("currency") : null;
    // Optional: a missing, duplicate or malformed intent (a stale page or no-JS submit) checks out without a key.
    const intents = form.getAll(checkoutIntentField);
    intent = intents.length === 1 ? checkoutIntent(intents[0]) : undefined;
    const surfaces = form.getAll("entry_surface");
    if (surfaces.length) {
      const known = surfaces.length === 1 ? knownCheckoutSurface(surfaces[0]) : undefined;
      if (!known) return privateJson({ error: "invalid_entry_surface" }, 400);
      surface = known;
    }
    // A navigator-only GPC signal can lower permission;
    // the form can never grant it. The SDK applies policy again at binding.
    if (form.has("signal_blocked")) privacy.gpc = true;
    const [touch, ...duplicates] = form.getAll("signal_touch");
    // Native submits have no browser SDK. Only parse a same-origin pricing
    // referrer after a stored grant; never forward the URL itself.
    if (touch === undefined && privacy.storedChoice === "granted" &&
        resolveEffectiveConsent(privacy, request.headers).ad_storage === "granted") {
      const ref = URL.parse(request.headers.get("referer") ?? "");
      if (ref?.origin === cfg.origin && isPricingPath(pagePath(ref.pathname))) attribution = parseSignalAttribution(ref);
    }
    if ((ga || signalEnabled) && resolveEffectiveConsent(privacy, request.headers).analytics_storage === "granted" &&
        !duplicates.length && typeof touch === "string" && touch.length <= 4096) {
      try { attribution = JSON.parse(touch); } catch { /* Omit malformed optional attribution. */ }
    }
  } catch {
    return privateJson({ error: "invalid_currency" }, 400);
  }
  if (typeof currency !== "string" || !Object.hasOwn(cfg.price.unit_amounts, currency)) {
    return privateJson({ error: "invalid_currency" }, 400);
  }
  if (!session) return privateRedirect(new URL(signInHref(pricingPath(currency, surface, locale)), cfg.origin));
  if (!isVerifiedSession(session)) return privateJson({ error: "authentication_required" }, 401);
  const backToPricing = new URL(pricingPath(currency, surface, locale), cfg.origin);
  const idempotency = intent ? { "idempotency-key": checkoutKey(cfg.price.key, session.id, currency, locale === "en" ? surface : locale + ":" + surface, intent) } : undefined;
  const analyticsAllowed = resolveEffectiveConsent(privacy, request.headers).analytics_storage === "granted";
  const attributedSurface = !analyticsAllowed && previewSurface(surface) ? pricingCheckoutSurface : surface;
  const pinnedLiveOps = resolveCheckoutLiveOps(request, privacy, currency, shown);
  try {
    const response = await providerFetch(resource(cfg, "checkout_sessions", false), {
      method: "POST",
      headers: { authorization: "Bearer " + cfg.secret, "content-type": "application/json", accept: "application/json", ...idempotency },
      body: JSON.stringify({
        subject: { end_user: session.id },
        line_items: [{ price: cfg.price.key, quantity: 1 }],
        currency_code: currency,
        metadata: { entry_surface: attributedSurface, ...liveOpsMetadata(
          { servedLiveOps: pinnedLiveOps },
          analyticsAllowed) },
        success_url: new URL("/dashboard?billing=return&session_id={CHECKOUT_SESSION_ID}" + (!explicitLocale || (locale === "en" && currency === "USD") ? "" : "&lang=" + locale + "&currency=" + currency), cfg.origin).href,
        cancel_url: new URL(pricingPath(currency, attributedSurface, locale), cfg.origin).href,
        consent_collection: { terms_required: true, terms_text: cfg.termsText, terms_version: cfg.termsVersion },
      }),
    });
    if (response.ok) {
      const body = await response.json();
      const location = stripeUrl(body?.url, "checkout.stripe.com");
      if (location) {
        if (ga || signalEnabled) {
          const prefix = cfg.parent + "/checkout_sessions/";
          const id = typeof body.name === "string" && body.name.startsWith(prefix) ? body.name.slice(prefix.length) : "";
          // Money normally returns a resource name; also accept an explicit ID if no name is supplied.
          const bindingId = body.name == null && typeof body.checkout_session_id === "string" ? body.checkout_session_id : id;
          if (lmIsParentSegment(bindingId, 1, 128)) {
            void signalCheckoutStarted(bindingId, currency, privacy, request.headers, attributedSurface).catch(() => console.warn("Checkout started signal unavailable"));
            void bindCheckoutAttribution({ checkoutSessionId: bindingId }, {
              apiKey: cfg.key, baseUrl: cfg.base, headers: request.headers, privacy, attribution,
              gaMeasurementId: ga ?? undefined, pageLocation: new URL("/pricing", canonicalOrigin),
              signal: AbortSignal.timeout(750),
            }).catch(() => console.warn("Checkout attribution binding unavailable"));
          }
        }
        const okRes = privateRedirect(location, 302);
        if ((request.headers.get("cookie") ?? "").includes(checkoutRetryCookie + "=")) okRes.headers.append("Set-Cookie", retryCookieHeader("", 0));
        if (!analyticsAllowed && hasOfferPinCookie(request)) okRes.headers.append("Set-Cookie", clearOfferPinCookie(request));
        return okRes;
      }
    }
  } catch { /* Fail closed on upstream errors and unexpected data. */ }
  backToPricing.searchParams.set("billing", "unavailable");
  const failRes = privateRedirect(backToPricing);
  if (intent) failRes.headers.append("Set-Cookie", retryCookieHeader(serializeRetryCookie(retryScopeHash(session.id, locale + ":" + currency + ":" + surface), intent), retryCookieMaxAge));
  return failRes;
}

// Stripe presentment units, not ISO exponents for ISK and UGX (those still use cents).
const zeroDecimal = new Set("BIF CLP DJF GNF JPY KMF KRW MGA PYG RWF VND VUV XAF XOF XPF".split(" "));
const threeDecimal = new Set("BHD JOD KWD OMR TND".split(" "));

/** Redeem reconciles settlement with Stripe; the scoped resource confirms ownership and value. */
export async function verifiedPaidCheckout(session: Session, sid: string) {
  const cfg = config();
  const key = process.env.SYLPHX_MONEY_API_KEY;
  if (!cfg || !key || !isVerifiedSession(session) || !liveCheckoutSessionId(sid)) return null;
  const headers = { authorization: "Bearer " + key, accept: "application/json" };
  try {
    const redemption = await providerFetch(new URL("/v1/money/checkout_sessions:redeem", cfg.base), {
      method: "POST", headers: { ...headers, "content-type": "application/json" },
      body: JSON.stringify({ checkout_session: sid }),
    });
    if (redemption.status !== 200) return null;
    const redeemed = await redemption.json();
    const name = redeemed?.checkout_session;
    const prefix = cfg.parent + "/checkout_sessions/";
    const suffix = typeof name === "string" && name.startsWith(prefix) ? name.slice(prefix.length) : "";
    if (redeemed?.paid !== true || suffix.length < 5 ||
        !(suffix.startsWith("chk_") || suffix.startsWith("chk-")) ||
        !lmIsParentSegment(suffix.slice(4), 1, 128)) return null;

    const response = await providerFetch(new URL("/v1/" + name, cfg.base), { headers });
    if (response.status !== 200) return null;
    const checkout = await response.json();
    if (checkout?.name !== name || checkout.subject?.end_user !== session.id || checkout.processor_session_id !== sid ||
        (checkout.livemode !== undefined && checkout.livemode !== null && checkout.livemode !== true) ||
        checkout.state !== "complete" || checkout.payment_status !== "paid" || checkout.denied_reason) return null;
    const { amount_total: amount, currency_code: currency } = checkout;
    if (!Number.isSafeInteger(amount) || amount <= 0 || typeof currency !== "string" || !currencyCodePattern.test(currency)) return null;
    return {
      name, value: amount / lmCurrencyDecDiv(zeroDecimal.has(currency) ? 1 : threeDecimal.has(currency) ? 2 : 0), currency,
      entry_surface: knownCheckoutSurface(checkout.metadata?.entry_surface) ?? pricingCheckoutSurface,
    };
  } catch {
    return null;
  }
}

export async function portal(request: Request) {
  const cfg = config();
  if (!cfg || !authConfigured()) return privateJson({ error: "billing_unavailable" }, 503);
  if (!sameOrigin(request, cfg.origin)) return privateJson({ error: "invalid_origin" }, 403);
  const session = await getSession(request);
  if (!session) return privateRedirect(new URL(signInHref("/dashboard"), cfg.origin));
  try {
    const headers = await endUserHeaders(cfg, session);
    if (headers) {
      const response = await providerFetch(resource(cfg, "portal_sessions:userCreate"), {
        method: "POST",
        headers: { ...headers, "content-type": "application/json" },
        body: JSON.stringify({ subject: { end_user: session.id }, return_url: new URL("/dashboard", cfg.origin).href }),
      });
      if (response.ok) {
        const location = stripeUrl((await response.json())?.url, "billing.stripe.com");
        if (location) return privateRedirect(location);
      } else if (response.status === 412) {
        const problem = await response.json();
        if (problem?.code === "INVALID_STATE" && Array.isArray(problem.details) &&
          problem.details.length === 1 && problem.details[0]?.reason === "no_customer") {
          return privateRedirect(new URL("/dashboard?billing=no_customer", cfg.origin));
        }
      }
    }
  } catch { /* Fail closed on upstream errors and unexpected data. */ }
  return privateRedirect(new URL("/dashboard?billing=unavailable", cfg.origin));
}

export type Entitlement =
  | { status: "entitled"; entitled: true }
  | { status: "not_entitled" | "unavailable" | "unauthenticated"; entitled: false };

/** No expiry is asserted: Money returns an authoritative boolean at read time, not an expiry. */
export async function getEntitlement(session: Session | null): Promise<Entitlement> {
  if (!session) return { status: "unauthenticated", entitled: false };
  const unavailable = { status: "unavailable", entitled: false } as const;
  const cfg = config();
  if (!cfg) return unavailable;
  try {
    const headers = await endUserHeaders(cfg, session);
    if (!headers) return unavailable;
    const url = resource(cfg, "entitlement_grants:getMine");
    url.searchParams.set("feature", feature);
    const response = await providerFetch(url, { headers });
    const body = response.ok ? await response.json() : null;
    const status = lmEntitlementStatus(response.ok, body?.subject_id === session.id, typeof body?.entitled === "boolean", body?.entitled === true);
    if (status === 0) return unavailable;
    return status === 2 ? { status: "entitled", entitled: true } : { status: "not_entitled", entitled: false };
  } catch {
    return unavailable;
  }
}

export type LicenceToken = { token: string; token_product: string; issue_time: string; expire_time: string; seats: number };
export type ListMineResult =
  | { status: "ok"; licence_tokens: LicenceToken[]; next_page_token: string }
  | { status: "unauthenticated" | "unavailable" };

function licence(value: unknown, expectedProduct: string): LicenceToken | null {
  if (!value || typeof value !== "object") return null;
  const item = value as Partial<LicenceToken>;
  const { token, token_product, issue_time, expire_time, seats } = item;
  if (typeof token !== "string" || !lmTokenLenOk(token.length) || token_product !== expectedProduct ||
    typeof issue_time !== "string" || !Number.isFinite(Date.parse(issue_time)) ||
    typeof expire_time !== "string" || !(Date.parse(expire_time) > Date.now()) ||
    typeof seats !== "number" || !lmSeatsValid(seats)) return null;
  return { token, token_product, issue_time, expire_time, seats };
}

/** Account-scoped offline credentials. Keep the result private; only the CLI exchange may deliver one. */
export async function listMine(session: Session | null, options: { pageToken?: string } = {}): Promise<ListMineResult> {
  if (!session) return { status: "unauthenticated" };
  const unavailable = { status: "unavailable" } as const;
  const cfg = config();
  if (!cfg || !tokenProduct || !lmPageTokenLenOk(options.pageToken?.length ?? 0)) return unavailable;
  try {
    const headers = await endUserHeaders(cfg, session);
    if (!headers) return unavailable;
    const url = resource(cfg, "licence_tokens:listMine");
    url.searchParams.set("filter", 'end_user = "' + session.id + '" AND token_product = "' + tokenProduct + '"');
    if (options.pageToken) url.searchParams.set("page_token", options.pageToken);
    const response = await providerFetch(url, { headers });
    if (!response.ok) return unavailable;
    const body = await response.json();
    if (!Array.isArray(body?.licence_tokens) || typeof body.next_page_token !== "string") return unavailable;
    const licence_tokens: LicenceToken[] = [];
    for (const item of body.licence_tokens) {
      const parsed = licence(item, tokenProduct);
      if (!parsed) return unavailable;
      licence_tokens.push(parsed);
    }
    return { status: "ok", licence_tokens, next_page_token: body.next_page_token };
  } catch {
    return unavailable;
  }
}
