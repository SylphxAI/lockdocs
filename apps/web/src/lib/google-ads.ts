import type { SignalConsent } from "@sylphx/sdk/signal";
import { ldmAdsConsentOk, ldmIsGoogleAdsId, ldmIsToken } from "./lockdocs-media-guards.generated";

export function validGoogleAdsId(id: unknown): id is string {
  return typeof id === "string" && ldmIsGoogleAdsId(id);
}

export function validGoogleAdsPurchaseLabel(label: unknown): label is string {
  return typeof label === "string" && ldmIsToken(label, 64);
}

export function fullAdsConsent(consent: SignalConsent) {
  return ldmAdsConsentOk(consent.ad_storage === "granted", consent.ad_user_data === "granted");
}

export function liveCheckoutSessionId(id: unknown): id is string {
  return typeof id === "string" && id.startsWith("cs_live_") && ldmIsToken(id.slice(8), 124);
}

export const purchaseConversionPath = "/api/billing/purchase-conversion";
export const claimedPurchasesKey = "lockdocs.ads-purchases.v1";
export const maxClaimedPurchases = 24;
export const transactionIdPattern = /^[a-f0-9]{32}$/;
export const currencyCodePattern = /^[A-Z]{3}$/;

export function claimedPurchases(value: string) {
  return value.split(",").filter(id => transactionIdPattern.test(id)).slice(-maxClaimedPurchases);
}
