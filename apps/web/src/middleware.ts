import { gpcWellKnownJson } from "@sylphx/solid-web/consent";
import { anonymousHome } from "./lib/anonymous-home";
import { createMiddleware } from "@solidjs/start/middleware";
import { legacySignIn } from "@/lib/auth-entry";
import { legacyGuide } from "@/lib/guide-redirects";
import { legacyAlias } from "@/lib/legacy-aliases";
import { allowIndexing } from "@/lib/indexing";
import { chinesePaths, pagePath } from "@/lib/locales";
export default createMiddleware({ onRequest: (event) => {
  if (!allowIndexing(event.request.headers)) event.response.headers.set("X-Robots-Tag", "noindex, nofollow");
  event.response.headers.set("X-Content-Type-Options", "nosniff");
  const { pathname: path, search, searchParams } = new URL(event.request.url);
  // The initial Stripe return must not send the query as a Referer, even before hydration.
  const checkoutReturn = pagePath(path) === "/dashboard" && searchParams.has("session_id");
  event.response.headers.set("Referrer-Policy", checkoutReturn ? "no-referrer" : "strict-origin-when-cross-origin");
  if (checkoutReturn) event.response.headers.set("Cache-Control", "private, no-store");
  event.response.headers.set("X-Frame-Options", path === "/api/analytics/tag" ? "SAMEORIGIN" : "DENY");
  if (event.request.method === "GET" || event.request.method === "HEAD") {
    if (path === "/.well-known/gpc.json") return new Response(event.request.method === "HEAD" ? null :
      JSON.stringify(gpcWellKnownJson("2026-12-28")), { headers: { "Content-Type": "application/json" } });
    const normalized = pagePath(path);
    const canonical = normalized.replace(/^\/zh-Hant(?=\/|$)/, "/zh-TW");
    if (canonical !== normalized && chinesePaths.includes(canonical)) {
      return new Response(null, { status: 308, headers: { Location: canonical + search } });
    }
  }
  return legacyGuide(event.request) ?? legacyAlias(event.request) ?? legacySignIn(event.request);
}, onBeforeResponse({ request, response }, { body }) {
  if (new URL(request.url).pathname !== "/") return;
  const { headers, status } = response;
  headers.append("Vary", "Authorization");
  if (headers.has("Cache-Control")) return;
  const policy = headers.get("Content-Security-Policy");
  // Decide after SSR, never sharing a cookie, a redirect or an error document.
  const share = import.meta.env.PROD && anonymousHome(request) && (status ?? 200) === 200 &&
    typeof body === "string" && headers.get("Content-Type")?.startsWith("text/html") &&
    policy?.includes("'sha256-") &&
    !policy.includes("'nonce-") &&
    headers.get("Vary")?.split(",").every(name => /^(Cookie|Authorization|Sec-GPC|Accept-Encoding)$/i.test(name.trim())) &&
    !headers.has("Set-Cookie") && !headers.has("Location") && !headers.has("X-Robots-Tag");
  headers.set("Cache-Control", share ? "public, max-age=0, s-maxage=60" : "private, no-store");
} });
