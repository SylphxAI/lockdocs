/** The browser mints one ID per checkout attempt. Money's create replays per ID, so a resubmit can't open a second session. */
export const checkoutIntentField = "checkout_intent";
const storageKey = "lockdocs.checkout.intent";

// Money replays a key's first non-5xx answer for 24 hours, even after its Stripe session completes. An attempt
// is reused for 30 minutes from its first submit: long enough for retries after a timeout or 5xx, and short enough
// that a replayed open session is still payable, since Stripe sessions last at least 30 minutes (24 hours by default).
export const attemptLifetime = 30 * 60_000;

export type CheckoutAttempt = { scope: string; intent: string; minted: number };

export function checkoutIntent(value: unknown): string | undefined {
  return typeof value === "string" && /^[a-f0-9]{64}$/.test(value) ? value : undefined;
}

export const checkoutRetryCookie = "__Host-lockdocs-checkout-retry";
export const retryCookieMaxAge = attemptLifetime / 1000;

export function mintCheckoutIntent() {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)), byte => byte.toString(16).padStart(2, "0")).join("");
}

function current(attempt: Partial<CheckoutAttempt> | null | undefined, scope: string, now: number) {
  const age = now - Number(attempt?.minted);
  return attempt?.scope === scope && checkoutIntent(attempt.intent) && age >= 0 && age < attemptLifetime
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
  if (matches.length !== 1) return undefined;
  const parts = matches[0].slice(prefix.length).split(".");
  if (parts.length !== 3) return undefined;
  const [scopeHash, intent, mintedRaw] = parts;
  const minted = Number(mintedRaw);
  if (scopeHash !== expectedScopeHash || !checkoutIntent(intent) || !Number.isFinite(minted)) return undefined;
  const age = now - minted;
  return age >= 0 && age < attemptLifetime ? intent : undefined;
}
