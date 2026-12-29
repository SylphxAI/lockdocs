import type { APIEvent } from "@solidjs/start/server";
import { googleAdsConfig, measurementId, signalConfig } from "@/lib/analytics-config";
import { signalRequestGpc, signalRequestPrivacy } from "@/lib/signal-privacy";

export const GET = ({ request }: APIEvent) => {
  const { region, storedChoice } = signalRequestPrivacy(request);
  return Response.json({
    measurementId: measurementId(),
    ...googleAdsConfig(),
    ...signalConfig(),
    region: region ?? null,
    storedChoice,
    gpc: signalRequestGpc(request.headers),
  }, { headers: { "Cache-Control": "private, no-store", Vary: "Sec-GPC, CF-IPCountry, Cookie" } });
};
