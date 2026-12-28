import { sitemapResponse } from "@sylphx/solid-web/crawl";
import { translatedPaths } from "@/lib/locales";
import { docPages } from "@/lib/docs";
import { context7AlternativePath, editorGuidePath, nextCookiesRecipePath } from "@/lib/editorial-routes";
import { canonicalOrigin } from "@/lib/indexing";

const paths = ["/", "/pricing", "/playground", "/legal/privacy", "/legal/terms", ...docPages.map(({ route }) => route), context7AlternativePath, editorGuidePath, nextCookiesRecipePath, ...translatedPaths];

export function GET() {
  return sitemapResponse(paths.map(path => ({ url: canonicalOrigin + path })), {
    headers: { "Cache-Control": "public, max-age=3600" },
  });
}
