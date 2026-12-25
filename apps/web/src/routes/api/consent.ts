import type { APIEvent } from "@solidjs/start/server";
import { appOrigin, privateJson, privateRedirect, sameOrigin } from "@/lib/auth";
import { BODY_TOO_LARGE, readBoundedText } from "@/lib/bounded-json";
import { canonicalOrigin } from "@/lib/indexing";
import { choiceLifetime, signalChoiceCookie, signalRequestGpc } from "@/lib/signal-privacy";

const MAX_CONSENT_BODY_BYTES = 8192;

export async function POST({ request }: APIEvent) {
  const url = new URL(request.url);
  const origin = appOrigin() ?? (["localhost", "127.0.0.1"].includes(url.hostname) ? url.origin : canonicalOrigin);
  if (!sameOrigin(request, origin) || request.headers.get("sec-fetch-site") === "cross-site") return privateJson({ error: "invalid_origin" }, 403);
  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/x-www-form-urlencoded") {
    return privateJson({ error: "invalid_form" }, 400);
  }
  const raw = await readBoundedText(request, MAX_CONSENT_BODY_BYTES);
  if (raw === BODY_TOO_LARGE) return privateJson({ error: "payload_too_large" }, 413);
  if (raw === null) return privateJson({ error: "invalid_form" }, 400);
  const data = new URLSearchParams(raw);
  const [choice, ...duplicates] = data.getAll("choice");
  if (duplicates.length || (choice !== "denied" && choice !== "analytics_only" && choice !== "granted")) {
    return privateJson({ error: "invalid_choice" }, 400);
  }
  const next = data.get("next");
  const target = new URL("/", origin);
  if (typeof next === "string" && /^\/(?![/\\]|api(?:\/|$))/i.test(next)) {
    const parsed = new URL(next, origin);
    if (parsed.origin === origin) {
      target.pathname = parsed.pathname;
      target.search = parsed.search;
      target.searchParams.delete("cookie_settings");
    }
  }
  const response = privateRedirect(target);
  const saved = signalRequestGpc(request.headers) ? "denied" : choice;
  response.headers.append("Set-Cookie", `${signalChoiceCookie}=${saved}; Max-Age=${choiceLifetime}; Path=/; Secure; SameSite=Lax`);
  return response;
}
