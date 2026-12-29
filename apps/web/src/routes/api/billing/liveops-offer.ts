import type { APIEvent } from "@solidjs/start/server";
import { appOrigin, privateJson, sameOrigin } from "@/lib/auth";
import { BODY_TOO_LARGE, readBoundedText } from "@/lib/bounded-json";
import { canonicalOrigin } from "@/lib/indexing";
import { acknowledgeOffer, isBillingCurrency, presentPricingOffer } from "@/lib/liveops-offer";

const MAX_OFFER_BODY_BYTES = 16 * 1024;

export async function POST({ request }: APIEvent) {
  const url = new URL(request.url);
  const origin = appOrigin() ?? (["localhost", "127.0.0.1"].includes(url.hostname) ? url.origin : canonicalOrigin);
  if (!sameOrigin(request, origin) || request.headers.get("sec-fetch-site") === "cross-site") {
    return privateJson({ error: "invalid_origin" }, 403);
  }
  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
    return privateJson({ error: "json_required" }, 415);
  }
  const raw = await readBoundedText(request, MAX_OFFER_BODY_BYTES);
  if (raw === BODY_TOO_LARGE) return privateJson({ error: "payload_too_large" }, 413);
  if (raw === null) return privateJson({ error: "invalid_request" }, 400);
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return privateJson({ error: "invalid_request" }, 400);
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return privateJson({ error: "invalid_request" }, 400);
  }
  const data = body as Record<string, unknown>;
  if (!isBillingCurrency(data.currency)) return privateJson({ error: "invalid_currency" }, 400);
  if (Object.hasOwn(data, "receipt")) return privateJson({ shown: await acknowledgeOffer(request, data) });
  const presented = await presentPricingOffer(request, data.currency, data.analyticsGranted);
  const res = privateJson({
    receipt: presented.receipt,
    variant: presented.variant,
    manifestVersion: presented.manifestVersion,
    currency: presented.currency,
  });
  if (presented.setCookie) res.headers.append("Set-Cookie", presented.setCookie);
  return res;
}
