import { billingCurrencies, knownCheckoutSurface, pricingCheckoutSurface } from "./analytics-events";
import { getSession } from "./auth";
import { isPricingPath, pageLocale, pagePath } from "./locales";
import { billingConfigured, getEntitlement, resolveCheckoutIntent } from "./money";

export async function accountDetails(request: Request) {
  const session = await getSession(request);
  const entitlement = await getEntitlement(session);
  const billing = billingConfigured();
  let checkoutIntent: { scope: string; intent: string } | undefined;
  if (session && billing) {
    const url = new URL(request.url);
    if (isPricingPath(pagePath(url.pathname))) {
      const locale = pageLocale(url.pathname);
      const currency = billingCurrencies.find(code => code === url.searchParams.get("currency")) ?? "USD";
      const surface = knownCheckoutSurface(url.searchParams.get("entry_surface")) ?? pricingCheckoutSurface;
      const scope = locale + ":" + currency + ":" + surface;
      const retry = url.searchParams.get("billing") === "unavailable";
      checkoutIntent = { scope, intent: resolveCheckoutIntent(request, session.id, scope, retry) };
    }
  }
  return { user: session ? { name: session.name || session.email || "Signed in" } : null, entitlement, billing, checkoutIntent };
}
