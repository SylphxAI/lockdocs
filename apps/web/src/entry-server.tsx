import { anonymousHome } from "./lib/anonymous-home";
import { randomBytes } from "node:crypto";
import { documentPolicy } from "@/lib/content-security-policy";
import { createHandler, StartServer } from "@solidjs/start/server";
import { getRequestEvent } from "solid-js/web";
import { defaultLocale } from "@/lib/locales";
import { localeForLocation } from "@/lib/site-language";
import { initialCookiePrompt, signalRequestGpc } from "@/lib/signal-privacy";

export default createHandler(() => <StartServer document={({ assets, children, scripts }) => {
  const request = getRequestEvent()?.request;
  const url = request && new URL(request.url);
  const lang = url ? localeForLocation(url.pathname, url.search) : defaultLocale;
  const prompt = initialCookiePrompt(request);
  return <html lang={lang} data-campaign-gpc={request && signalRequestGpc(request.headers) ? "1" : undefined}><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width, initial-scale=1"/><meta name="theme-color" content="#06080C"/><link rel="manifest" href="/manifest.webmanifest"/><link rel="icon" href="/icon.svg"/><link rel="apple-touch-icon" href="/apple-touch-icon-180.png"/>{assets}</head><body data-cookie-prompt={prompt ? "1" : undefined}><div id="app">{children}</div>{scripts}</body></html>;
}} />, async event => {
  // Even a clean URL carries the document’s GPC state into SPA navigation.
  event.response.headers.append("Vary", "Sec-GPC");
  const share = anonymousHome(event.request);
  if (!share) event.response.headers.append("Vary", "CF-IPCountry");
  event.response.headers.append("Vary", "Cookie");
  if (new URL(event.request.url).search) event.response.headers.set("Cache-Control", "private, no-store");
  // Resolve the lazy route before SSR: a cold Suspense boundary would emit
  // a second inline script not covered by the static hydration CSP.
  if (share) await event.routes.find(route => route.path === "/")?.component.preload();
  const nonce = share ? undefined : randomBytes(18).toString("base64");
  event.response.headers.set("Content-Security-Policy", documentPolicy(nonce, import.meta.env.DEV));
  return share ? { mode: "async" } : { nonce };
});
