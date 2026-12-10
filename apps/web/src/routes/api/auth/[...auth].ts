import type { APIEvent } from "@solidjs/start/server";
import { accountDetails } from "@/lib/account";
import {
  appOrigin,
  beginPasskey,
  emailSignIn,
  finishOAuth,
  privateJson,
  privateRedirect,
  sessionStatus,
  signInOptions,
  signOut,
  startOAuth,
  verifyPasskey,
} from "@/lib/auth";
import { signInHref, validateNext } from "@/lib/auth-entry";
import { hasPublicOrigin } from "@/lib/public-origin";

function authSegment(request: Request, param?: string): string {
  if (typeof param === "string" && param.length > 0) return param;
  const pathname = new URL(request.url).pathname;
  return pathname.startsWith("/api/auth/") ? pathname.slice("/api/auth/".length) : "";
}

export async function GET({ request, params }: APIEvent) {
  const segment = authSegment(request, params?.auth);
  if (segment === "google" || segment === "github") return startOAuth(request, segment);
  if (segment === "callback") return finishOAuth(request);
  if (segment === "options") return signInOptions(request);
  if (segment === "session") return sessionStatus(request);
  if (segment === "account") return privateJson(await accountDetails(request));
  if (segment === "sign-in") {
    const query = new URL(request.url).searchParams;
    const providers = query.getAll("provider");
    if (providers.length === 1 && (providers[0] === "github" || providers[0] === "google")) {
      return startOAuth(request, providers[0]);
    }
    if (providers.length) return privateJson({ error: "invalid_provider" }, 400);
    const origin = appOrigin();
    if (!origin || !hasPublicOrigin(request, origin)) return privateJson({ error: "invalid_origin" }, 403);
    const next = validateNext(query.getAll("next").length === 1 ? query.get("next") : null);
    return privateRedirect(new URL(signInHref(next), origin));
  }
  return privateJson({ error: "not_found" }, 404);
}

export async function POST({ request, params }: APIEvent) {
  const segment = authSegment(request, params?.auth);
  if (segment === "sign-in") return emailSignIn(request);
  if (segment === "sign-out") return signOut(request);
  if (segment === "passkey/begin") return beginPasskey(request);
  if (segment === "passkey/verify") return verifyPasskey(request);
  return privateJson({ error: "not_found" }, 404);
}
