import {
  lsAttemptLifetimeMs,
  lsHexLowerByteOk,
  lsIntentActive,
  lsIntentHexLenOk,
  lsRetryCookieMaxAgeSec,
  lsRetryCookieOk,
} from "./lockdocs-session.generated";

/** The browser mints one ID per checkout attempt. Money's create replays per ID, so a resubmit can't open a second session. */
export const checkoutIntentField = "checkout_intent";
const storageKey = "lockdocs.checkout.intent";

// Money replays a key's first non-5xx answer for 24 hours, even after its Stripe session completes. An attempt
// is reused for 30 minutes from its first submit: long enough for retries after a timeout or 5xx, and short enough
// that a replayed open session is still payable, since Stripe sessions last at least 30 minutes (24 hours by default).
export const attemptLifetime = lsAttemptLifetimeMs();

export type CheckoutAttempt = { scope: string; intent: string; minted: number };

export function checkoutIntent(value: unknown): string | undefined {
  if (typeof value !== "string" || lsIntentHexLenOk(value.length) !== 1) return undefined;
  for (let i = 0; i < value.length; i++) {
    if (lsHexLowerByteOk(value.charCodeAt(i)) !== 1) return undefined;
  }
  return value;
}

export const checkoutRetryCookie = "__Host-lockdocs-checkout-retry";
export const retryCookieMaxAge = lsRetryCookieMaxAgeSec();

export function mintCheckoutIntent() {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)), byte => byte.toString(16).padStart(2, "0")).join("");
}

function isActive(now: number, minted: number) {
  return Number.isSafeInteger(now) && Number.isSafeInteger(minted) && now >= 0 && minted >= 0 &&
    lsIntentActive(now, minted) === 1;
}

function current(attempt: Partial<CheckoutAttempt> | null | undefined, scope: string, now: number) {
  const minted = Number(attempt?.minted);
  return attempt?.scope === scope && checkoutIntent(attempt.intent) && isActive(now, minted)
    ? attempt as CheckoutAttempt : undefined;
}

/**
 * A resubmit from the same page, or a return from a failed checkout, continues the attempt for the same
 * currency and surface. A fresh visit, a Stripe cancel return, another currency or surface, or an attempt
 * older than `attemptLifetime` starts a new one.
 */
export function attemptIntent(scope: string, retry: boolean, page: { attempt?: CheckoutAttempt },
  storage: () => Storage = () => sessionStorage, now = Date.now(), seedIntent?: string) {
  let attempt = current(page.attempt, scope, now);
  if (!attempt && retry) {
    try { attempt = current(JSON.parse(storage().getItem(storageKey) ?? "null"), scope, now); }
    catch { /* Unavailable or stale storage starts a new attempt. */ }
  }
  if (!attempt) {
    attempt = { scope, intent: seedIntent && checkoutIntent(seedIntent) ? seedIntent : mintCheckoutIntent(), minted: now };
    try { storage().setItem(storageKey, JSON.stringify(attempt)); } catch { /* The page keeps its own attempt. */ }
  }
  page.attempt = attempt;
  return attempt.intent;
}

export function serializeRetryCookie(scopeHash: string, intent: string, now = Date.now()): string {
  return scopeHash + "." + intent + "." + now;
}

export function parseRetryCookie(cookies: string, expectedScopeHash: string, now = Date.now()): string | undefined {
  const prefix = checkoutRetryCookie + "=";
  const matches = cookies.split(";").map(part => part.trim()).filter(part => part.startsWith(prefix));
  const parts = matches.length === 1 ? matches[0].slice(prefix.length).split(".") : [];
  const [scopeHash, intent, mintedRaw] = parts;
  const minted = Number(mintedRaw);
  const safeTimes = Number.isSafeInteger(now) && Number.isSafeInteger(minted) && now >= 0 && minted >= 0;
  return safeTimes && lsRetryCookieOk(
    matches.length,
    parts.length,
    scopeHash === expectedScopeHash ? 1 : 0,
    checkoutIntent(intent) ? 1 : 0,
    now,
    minted,
  ) === 1 ? intent : undefined;
}
