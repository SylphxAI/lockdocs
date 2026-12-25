import { message } from "./messages";
import { expanded, isLocale } from "./locales";
import { useLocation } from "@solidjs/router";
import { useContext } from "solid-js";
import { CampaignPolicy, withCampaign } from "./campaign-navigation";
import { billingCurrencies, type CheckoutSurface } from "./analytics-events";
import { pricingPath, signInLocale } from "./auth-entry";
import { localizedPath, pageLocale, pagePath } from "./locales";

export function localeForLocation(pathname: string, search: string) {
  const lang = new URLSearchParams(search).get("lang");
  if (pagePath(pathname) === "/dashboard" && isLocale(lang)) return lang;
  return pagePath(pathname) === "/sign-in" ? signInLocale(search) : pageLocale(pathname);
}

export function useSiteLanguage() {
  const location = useLocation();
  const locale = () => localeForLocation(location.pathname, location.search);
  const currency = () => {
    const selected = new URLSearchParams(location.search).get("currency");
    return billingCurrencies.find(code => code === selected) ?? "USD";
  };
  const campaignPolicy = useContext(CampaignPolicy);
  const carryCampaign = (href: string) => {
    const policy = campaignPolicy?.() ?? "none";
    return policy === "none" ? href : withCampaign(href, location.search, policy === "full");
  };
  return {
    carryCampaign,
    currency,
    proHref: (surface: CheckoutSurface) => carryCampaign(pricingPath(currency(), surface, locale())),
    locale,
    text: (en: string, zh: string) => {
      const lang = locale();
      return expanded(lang) ? message(lang, en) : lang === "en" ? en : zh;
    },
    href: (path: string) => localizedPath(path, locale()),
    campaignHref: (path: string) => carryCampaign(path === "/pricing" ? pricingPath(currency(), undefined, locale()) : localizedPath(path, locale())),
  };
}
