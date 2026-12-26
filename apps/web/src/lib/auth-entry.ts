import { knownCheckoutSurface, pricingCheckoutSurface, proPrice } from "./analytics-events";
import { isLocale, isPricingPath, defaultLocale, localizedPath, pageLocale, type Locale } from "./locales";
import {
  lsCliNextLenOk,
  lsCliPortOk,
  lsPricingQueryCountOk,
  lsSingleCandidateOk,
} from "./lockdocs-session.generated";

export function signInLocale(search: string): Locale {
  const params = new URLSearchParams(search);
  const languages = params.getAll("lang");
  const lang = languages[0];
  if (lsSingleCandidateOk(languages.length) === 1 && isLocale(lang)) return lang;
  const targets = params.getAll("next");
  return pageLocale(validateNext(lsSingleCandidateOk(targets.length) === 1 ? targets[0] : null).split("?", 1)[0]);
}

export function signInLanguageHref(href: string, search: string, locale: Locale) {
  // Keep Auth state byte-for-byte. Carry campaign parameters separately under existing consent rules.
  const state = search.slice(1).split("&").filter(pair => {
    const key = new URLSearchParams("&" + pair).keys().next().value;
    return key === "next" || key === "auth" || key === "error";
  });
  return href + (href.includes("?") ? "&" : "?") + [...state, "lang=" + locale].join("&");
}

const aliases = new Set(["/login", "/signup", "/sign-up", "/register", "/forgot-password"]);

export function signInHref(next: string) {
  return "/sign-in?" + new URLSearchParams({ next });
}

export function pricingPath(currency: string, entrySurface?: unknown, locale: Locale = defaultLocale) {
  const query = new URLSearchParams();
  if (currency !== "USD" && Object.hasOwn(proPrice.unit_amounts, currency)) query.set("currency", currency);
  const surface = knownCheckoutSurface(entrySurface);
  if (surface && surface !== pricingCheckoutSurface) query.set("entry_surface", surface);
  return localizedPath("/pricing", locale) + (query.size ? "?" + query : "");
}

export function isCliCode(value: string | null): value is string {
  return value !== null && /^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/.test(value);
}

/** Accept only known return pages and the CLI's exact loopback-consent input. */
export function validateNext(value: string | null): string {
  if (value && (value === "/dashboard" || isPricingPath(value))) return value;
  // Auth accepts only exact, unencoded pricing keys/values, each at most once.
  // Campaign data is not part of the Auth return target.
  const queryIndex = value?.indexOf("?") ?? -1;
  if (value && queryIndex > 0 && isPricingPath(value.slice(0, queryIndex))) {
    const query = value.slice(queryIndex + 1);
    const params = new URLSearchParams(query);
    if (lsPricingQueryCountOk(params.size) !== 1 || params.toString() !== query) return "/dashboard";
    const seen = new Set<string>();
    for (const [key, param] of params) {
      if (seen.has(key) || !(key === "currency" ? Object.hasOwn(proPrice.unit_amounts, param)
        : key === "entry_surface" && knownCheckoutSurface(param))) return "/dashboard";
      seen.add(key);
    }
    return value;
  }
  const prefix = "/cli/authorize?";
  if (!value?.startsWith(prefix) || lsCliNextLenOk(value.length) !== 1 || /[^a-zA-Z0-9_?&=/-]/.test(value)) return "/dashboard";
  const query = value.slice(prefix.length);
  if (!/^[a-z]+=[A-Za-z0-9_-]+(?:&[a-z]+=[A-Za-z0-9_-]+){2}$/.test(query)) return "/dashboard";
  const params = new URLSearchParams(query);
  const port = params.get("port");
  const state = params.get("state");
  const challenge = params.get("challenge");
  if (!port || !/^[1-9][0-9]{0,4}$/.test(port) || lsCliPortOk(Number(port)) !== 1 ||
      !isCliCode(state) || !isCliCode(challenge)) return "/dashboard";
  return prefix + new URLSearchParams({ port, state, challenge });
}

export function legacySignIn(request: Request) {
  if (request.method !== "GET" && request.method !== "HEAD") return;
  const url = new URL(request.url);
  if (!aliases.has(url.pathname.replace(/\/$/, ""))) return;
  const candidates = ["next", "nextUrl", "returnUrl", "returnTo"].flatMap(key => url.searchParams.getAll(key));
  const location = candidates.length ? signInHref(validateNext(lsSingleCandidateOk(candidates.length) === 1 ? candidates[0] : null)) : "/sign-in";
  return new Response(null, { status: 308, headers: { Location: location, "Cache-Control": "private, no-store" } });
}
