import { neutralHome } from "./anonymous-home";
import { resolveEffectiveConsent, type SignalPrivacy } from "@sylphx/sdk/signal";

export const signalStorageKey = "lockdocs.signal.v1";
export const signalChoiceKey = signalStorageKey + ".consent";
export const signalChoiceCookie = "__Host-lockdocs-signal-choice";
export const choiceLifetime = 180 * 24 * 60 * 60;
export type StoredChoice = NonNullable<SignalPrivacy["storedChoice"]>;

export function readSignalChoice(cookies: string): StoredChoice | undefined {
  const prefix = signalChoiceCookie + "=";
  const [entry, ...duplicates] = cookies.split(";").map(part => part.trim()).filter(part => part.startsWith(prefix));
  if (entry === undefined) return;
  const value = entry.slice(prefix.length);
  return !duplicates.length && (value === "granted" || value === "analytics_only") ? value : "denied";
}

export function signalRequestGpc(headers?: Headers) {
  return resolveEffectiveConsent({ storedChoice: "granted" }, headers).analytics_storage === "denied";
}

export function signalRequestPrivacy(request: Request): SignalPrivacy {
  // Cloudflare sets the country on the request at the public edge. Do not
  // substitute a browser-provided country or geolocate the server's IP.
  return { region: request.headers.get("cf-ipcountry") ?? undefined,
    storedChoice: readSignalChoice(request.headers.get("cookie") ?? "") };
}

export function initialCookiePrompt(request?: Request) {
  if (request && new URL(request.url).searchParams.get("cookie_settings") === "1") return true;
  // On the shared shell, wait for the private /api/analytics/config region
  // before showing the dock. Tracking remains off until consent resolves.
  if (request && neutralHome(new URL(request.url))) return false;
  const privacy = request ? signalRequestPrivacy(request) : {};
  return !privacy.storedChoice && !signalRequestGpc(request?.headers) &&
    resolveEffectiveConsent(privacy).analytics_storage === "denied";
}

const excludedCookieSettingsKeys = new Set(["cookie_settings", "code", "state", "challenge", "token", "session_id", "email"]);

export function preservedCookieSettingsParams(search: string): [string, string][] {
  return [...new URLSearchParams(search).entries()].filter(([key]) => !excludedCookieSettingsKeys.has(key));
}
