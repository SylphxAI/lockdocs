import { canonicalOrigin } from "./indexing";

export const defaultLocale = "en";
export const languages = {
  en: "English", es: "Español", fr: "Français", de: "Deutsch", it: "Italiano",
  "pt-BR": "Português (Brasil)", ja: "日本語", ko: "한국어", "zh-TW": "繁體中文", "zh-CN": "简体中文",
} as const;
export type Locale = keyof typeof languages;
export type ExpansionLocale = Exclude<Locale, "en" | "zh-TW">;
export const locales = Object.keys(languages) as Locale[];
export const isLocale = (value: unknown): value is Locale => typeof value === "string" && Object.hasOwn(languages, value);
export const expanded = (locale: Locale): locale is ExpansionLocale => locale !== "en" && locale !== "zh-TW";
export const ogLocale: Record<Locale, string> = {
  en: "en_US", es: "es_ES", fr: "fr_FR", de: "de_DE", it: "it_IT", "pt-BR": "pt_BR",
  ja: "ja_JP", ko: "ko_KR", "zh-TW": "zh_TW", "zh-CN": "zh_CN",
};
const pages = ["/", "/docs", "/playground", "/pricing"];
const routes = new Map<string, { locale: Locale; base: string }>();
for (const locale of locales) {
  for (const base of pages) {
    const path = locale === defaultLocale ? base : "/" + locale + (base === "/" ? "" : base);
    routes.set(path, { locale, base });
  }
}
export const translatedPaths = [...routes.keys()].filter(path => !pages.includes(path));
export const chinesePaths = translatedPaths.filter(path => pageLocale(path) === "zh-TW");
export type PricingPath = "/pricing" | `/${ExpansionLocale | "zh-TW"}/pricing`;
export const isPricingPath = (path: string): path is PricingPath => routes.get(path)?.base === "/pricing";

export function pagePath(pathname: string) {
  return pathname.replace(/\/+$/, "") || "/";
}
export function pageLocale(pathname: string): Locale {
  return routes.get(pagePath(pathname))?.locale ?? defaultLocale;
}
export function localizedPath(pathname: string, locale: Locale) {
  const path = pagePath(pathname);
  const route = routes.get(path);
  if (!route) return path;
  return locale === defaultLocale ? route.base : "/" + locale + (route.base === "/" ? "" : route.base);
}
export function pageLinks(pathname: string) {
  const english = localizedPath(pathname, defaultLocale);
  const available: Locale[] = pages.includes(english) ? locales : [defaultLocale];
  return {
    canonical: canonicalOrigin + pagePath(pathname),
    alternates: [
      ...available.map(locale => ({ locale, href: canonicalOrigin + localizedPath(english, locale) })),
      { locale: "x-default", href: canonicalOrigin + english },
    ],
  };
}
