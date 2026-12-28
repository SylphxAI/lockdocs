import { robotsResponse } from "@sylphx/solid-web/crawl";
import type { APIEvent } from "@solidjs/start/server";
import { allowIndexing, canonicalOrigin } from "@/lib/indexing";
export function GET({request}: APIEvent) {
  return robotsResponse(allowIndexing(request.headers)
    ? { rules: [{ userAgent: "*", allow: "/" }], sitemap: `${canonicalOrigin}/sitemap.xml` }
    : { rules: [{ userAgent: "*", disallow: "/" }] },
    { headers: { "Cache-Control": "no-store" } });
}
