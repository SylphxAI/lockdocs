import { gpcDiscovery } from "@sylphx/solid-web/consent";
import { applyDocumentCache } from "@sylphx/solid-web/http";
import { hydrationHash } from "./lib/content-security-policy";
import { publicPaths } from "./lib/anonymous-home";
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
  const discovery = gpcDiscovery(event.request, "2026-12-28");
  if (discovery) return discovery;
  if (event.request.method === "GET" || event.request.method === "HEAD") {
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
  applyDocumentCache(request, { headers, status: status ?? 200 }, body, {
    publicPaths, scriptHash: hydrationHash, sharedSeconds: import.meta.env.PROD ? 60 : 0,
  });
} });
