// Only the bare landing page is independent of locale, attribution and identity.
export const publicPaths = new Set(["/"]);
// Render a fixed shell even when the cache helper rejects a private request.
export function neutralHome(url: URL) {
  return publicPaths.has(url.pathname) && !url.search;
}
