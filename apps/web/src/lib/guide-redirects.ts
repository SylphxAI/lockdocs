import { checkoutCampaign } from "./checkout-campaign";
import { readSignalChoice, signalRequestGpc } from "./signal-privacy";

const legacyPaths = new Set(["/quickstart", "/download"]);
const campaignFields = ["utm_source", "utm_medium", "utm_campaign", "utm_id", "utm_term", "utm_content", "ref"];

export function legacyGuide(request: Request) {
  if (request.method !== "GET" && request.method !== "HEAD") return;
  const url = new URL(request.url);
  if (!legacyPaths.has(url.pathname.replace(/\/$/, ""))) return;
  const choice = readSignalChoice(request.headers.get("cookie") ?? "");
  const blocked = choice === "denied" || signalRequestGpc(request.headers);
  const query = new URLSearchParams(!blocked && choice === "granted" ? checkoutCampaign(url.searchParams) : undefined);
  for (const key of blocked ? [] : campaignFields) {
    const [value, ...duplicates] = url.searchParams.getAll(key);
    if (!duplicates.length && value && /^[\p{L}\p{N} ._+-]{1,200}$/u.test(value)) query.set(key, value);
  }
  return new Response(null, { status: 301, headers: { "Cache-Control": "private, no-store", Vary: "Cookie, Sec-GPC", Location: query.size ? "/guide?" + query : "/guide" } });
}
