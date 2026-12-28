import { Seo } from "@sylphx/solid-web/seo";
import { pageAlternates, pagePath, pageLocale, ogLocale } from "@/lib/locales";
import { Meta, Title } from "@solidjs/meta";
import { useLocation } from "@solidjs/router";
import { canonicalOrigin } from "@/lib/indexing";

export function PageMeta(props: {title: string; description: string; unlisted?: boolean | "noindex"}) {
  const location = useLocation();
  return <>{props.unlisted ? <>
    <Title>{props.title}</Title>
    <Meta name="description" content={props.description}/>
    <Meta name="robots" content={props.unlisted === "noindex" ? "noindex" : "noindex, nofollow"}/>
  </> : <>
    <Seo title={props.title} description={props.description} origin={canonicalOrigin}
      path={pagePath(location.pathname)} alternates={pageAlternates(location.pathname)}
      image="/og-image.png" twitterCard="summary_large_image" jsonLd={false}/>
    <Meta property="og:locale" content={ogLocale[pageLocale(location.pathname)]}/>
  </>}</>;
}
