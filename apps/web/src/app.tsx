import type { ParentProps } from "solid-js";
import { createEffect, Suspense } from "solid-js";
import { Router } from "@solidjs/router";
import { FileRoutes } from "@solidjs/start/router";
import { MetaProvider } from "@solidjs/meta";
import { A as Link, useLocation, useSearchParams } from "@solidjs/router";
import { ArrowUpRight, Braces, GitFork } from 'lucide-solid';
import '@fontsource-variable/inter';
import './fonts/jetbrains-mono.css';
import './globals.css';
import { context7AlternativePath, editorGuidePath } from "@/lib/editorial-routes";
import { pypiUrl } from "@/lib/install";
import { CookieSettings, CookieSettingsButton } from "@/components/cookie-settings";


import { useSiteLanguage } from "@/lib/site-language";
import { languages, locales, type Locale, localizedPath, pagePath } from "@/lib/locales";
import { upgradeExample, upgradePreviewPath } from "@/lib/upgrade-examples";
import { pricingPath, signInLanguageHref, validateNext } from "@/lib/auth-entry";

const github = 'https://github.com/SylphxAI/lockdocs';
function Wordmark() {
  const { campaignHref } = useSiteLanguage();
  return <Link href={campaignHref("/")} class="wordmark"><img src="/brand/lockdocs.svg" alt="" width="31" height="31"/><span>lockdocs<span class="wordmark-dot">.</span></span></Link>;
}
function Layout(props: ParentProps) {
  const { locale, campaignHref, carryCampaign, text } = useSiteLanguage();
  const location = useLocation();
  const [query] = useSearchParams();
  createEffect(() => { document.documentElement.lang = locale(); });
  const targetLocale = () => locale() === "en" ? "zh-TW" : "en";
  const switchHref = (target: Locale) => {
    const current = pagePath(location.pathname);
    if (current === "/sign-in") return signInLanguageHref(carryCampaign(current), location.search, target);
    const path = localizedPath(current, target);
    if (path === current) return carryCampaign(localizedPath("/", target));
    const base = localizedPath(path, "en");
    const example = base === "/playground" && upgradeExample(location.search);
    if (example) return carryCampaign(upgradePreviewPath(path, example));
    return carryCampaign(base === "/pricing"
      ? pricingPath(typeof query.currency === "string" ? query.currency : "USD", query.entry_surface, target)
      : path);
  };
  function selectLanguage(target: Locale) {
    const link = new URL(switchHref(target), window.location.origin);
    if (link.pathname === "/sign-in") {
      const targets = link.searchParams.getAll("next");
      const next = validateNext(targets.length === 1 ? targets[0] : null);
      const [path, query] = next.split("?");
      if (localizedPath(path, "en") === "/pricing") {
        link.searchParams.set("next", localizedPath(path, target) + (query ? "?" + query : ""));
      }
    }
    window.location.assign(link.href);
  }
  return <>
    <a class="skip" href="#main">{text("Skip to content", "跳至主要內容")}</a>
    <header class="site-header"><div class="wrap header-inner">
      <Wordmark />
      <nav aria-label={text("Main navigation", "主選單")} class="main-nav"><Link href={campaignHref("/docs")}>{text("Docs", "文件")}</Link><Link href={campaignHref("/playground")}>{text("Playground", "試用工具")}</Link><Link href={campaignHref("/pricing")}>{text("Pricing", "價格")}</Link></nav>
      <div class="header-tools"><Link class="language-link" href={switchHref(targetLocale())} lang={targetLocale()} hreflang={targetLocale()}>{languages[targetLocale()]}</Link>
        <select class="locale-picker" aria-label="Language" onChange={event => {
          const target = locales.find(code => code === event.currentTarget.value);
          if (target && target !== locale()) selectLanguage(target);
        }}>{locales.map(code => <option lang={code} value={code} selected={code === locale()}>{languages[code]}</option>)}</select><a class="repo-link" href={github} aria-label="Lockdocs on GitHub"><GitFork size={17}/></a><Link href="/dashboard" class="account-link">{text("Account", "帳戶")} <ArrowUpRight size={13}/></Link></div>
    </div></header>
    <main id="main"><Suspense>{props.children}</Suspense></main>
    <footer class="site-footer"><div class="wrap footer-inner"><Wordmark/><p>{text("Exact-version docs, by Sylphx.", "由 Sylphx 打造，查閱指定版本的文件。")} </p><nav aria-label={text("Footer navigation", "頁尾導覽")}><Link href="/benchmarks">{text("Benchmarks", "評測結果")}</Link><Link href="/compare">{text("Compare", "工具比較")}</Link><Link href={context7AlternativePath}>{text("Context7 alternative", "Context7 替代方案")}</Link><Link href={editorGuidePath}>{text("Editor setup", "編輯器設定")}</Link><a href={github}><Braces size={14}/> {text("Source", "原始碼")}</a><a href={pypiUrl}>PyPI</a><Link href="/legal/privacy">{text("Privacy", "隱私權")}</Link><Link href="/legal/terms">{text("Terms", "服務條款")}</Link><CookieSettingsButton /></nav></div></footer>
  </>;
}

export default function App() {
 return <Router root={props => <MetaProvider><CookieSettings><Layout>{props.children}</Layout></CookieSettings></MetaProvider>}><FileRoutes /></Router>;
}
