import { A } from "@solidjs/router";
import { PageMeta } from "./page-meta";
import { JsonLd } from "./json-ld";
import { EditorialFaq } from "./editorial";
import { canonicalOrigin } from "@/lib/indexing";
import { freeOffer, lockdocsApplication } from "@/lib/storefront-schema";
import { useSiteLanguage } from "@/lib/site-language";
import { copy } from "@/lib/messages";
import type { ExpansionLocale } from "@/lib/locales";

export function RegionalOverview(props: { language: ExpansionLocale; docs: boolean }) {
  const { href, campaignHref, proHref } = useSiteLanguage();
  const t = () => copy[props.language];
  const url = () => canonicalOrigin + href(props.docs ? "/docs" : "/");
  const title = () => props.docs ? t().Docs : t().Home;
  return <div class="wrap content-section regional">
    <PageMeta title={title() + " · Lockdocs"} description={t().Intro}/>
    <JsonLd data={props.docs ? { "@context": "https://schema.org", "@type": "CollectionPage", url: url(), inLanguage: props.language, name: title(), description: t().Intro } : lockdocsApplication(url(), [freeOffer("USD")])}/>
    <div class="page-intro"><div class="kicker"><span/> Lockdocs / MCP</div><h1>{title()}</h1><p>{t().Intro}</p></div>
    <div class="hero-actions"><A class="button primary" href={campaignHref("/playground")}>{t().Play}</A>
      <A class="button secondary" href={props.docs ? "/guide" : campaignHref("/docs")}>{props.docs ? t().Docs + " (EN)" : t().Docs}</A></div>
    <section class="plan-grid">
      <article class="surface plan"><h2>{t()["Install Lockdocs"]}</h2><p>{t().Setup}</p><pre>npx -y @sylphx/lockdocs setup</pre><a href="/guide/setup" lang="en">MCP (EN)</a></article>
      <article class="surface plan"><h2>{t().Lookup}</h2><p>{t().Tools}</p><pre>lockdocs resolve react</pre><a href="/reference/tools" lang="en">API (EN)</a></article>
    </section>
    <section class="terms"><div><h2>{t().Upgrade}</h2><p>{t().ProA}</p><A class="button secondary" href={proHref(props.docs ? "article_docs" : "home_pro_band")}>{t().Pricing}</A></div></section>
    <EditorialFaq url={url()} heading={t().FAQ} items={[{question: t().FreeQ, answer: t().FreeA}, {question: t().Offline, answer: t().Local}]}/>
  </div>;
}
