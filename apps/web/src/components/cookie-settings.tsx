import { createContext, createEffect, createSignal, For, onCleanup, Show, useContext, type ParentProps } from "solid-js";
import { useLocation } from "@solidjs/router";
import { CampaignPolicy } from "@/lib/campaign-navigation";
import type { CheckoutSurface, ProSurface, TrackEvent } from "@/lib/analytics-events";
import { preservedCookieSettingsParams, type StoredChoice } from "@/lib/signal-privacy";
import { useSiteLanguage } from "@/lib/site-language";
import { createCookieConsent } from "./cookie-consent";
import { CookiePanel } from "./cookie-panel";
import type { PurchaseDestinations } from "./cookie-google-analytics";

const CookieContext = createContext<{
  ready: () => boolean;
  canReportExport: () => boolean;
  trackEvent: TrackEvent;
  beginCheckout: (form: HTMLFormElement, currency: string, surface: CheckoutSurface) => void;
  isOpen: () => boolean;
  open: (button: HTMLButtonElement) => void;
  configured: () => boolean;
  adsReady: () => boolean;
  purchaseSignalReady: () => boolean;
  claimPurchase: (sid: string, destinations: PurchaseDestinations, abort: AbortSignal) => Promise<void>;
}>();
export const useCookieSettings = () => useContext(CookieContext)!;

// Count an offer when it comes into view with analytics active, once per mount.
// No observer or replay of pre-consent impressions while analytics is disabled.
export function useProImpression(surface: ProSurface) {
  const { ready, trackEvent } = useCookieSettings();
  const [element, setElement] = createSignal<HTMLElement>();
  let seen = false;
  createEffect(() => {
    const target = element();
    if (!target || seen || !ready()) return;
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting && entry.intersectionRatio >= 0.25) &&
        trackEvent("paywall_view", { entry_surface: surface })) {
        seen = true;
        observer.disconnect();
      }
    }, { threshold: 0.25 });
    observer.observe(target);
    onCleanup(() => observer.disconnect());
  });
  return (target: HTMLElement) => { setElement(target); };
}

export function CookieSettings(props: ParentProps) {
  const { initialPrompt, configured, protectedByGpc, campaignPolicy, choose, ...analytics } = createCookieConsent(value => setOpen(value || !!trigger));
  const [open, setOpen] = createSignal(initialPrompt);
  let trigger: HTMLButtonElement | undefined;
  let panel: HTMLElement | undefined;

  createEffect(() => {
    if (!open() || !panel) return;
    const element = panel;
    const root = document.documentElement;
    const reserveSpace = () => root.style.setProperty("--cookie-bar-height", element.getBoundingClientRect().height + "px");
    const observer = new ResizeObserver(reserveSpace);
    reserveSpace();
    observer.observe(element);
    onCleanup(() => {
      observer.disconnect();
      root.style.removeProperty("--cookie-bar-height");
    });
  });

  function close() { setOpen(false); trigger?.focus(); trigger = undefined; }
  function showFrom(button: HTMLButtonElement) {
    trigger = button;
    setOpen(true);
    queueMicrotask(() => panel?.focus());
  }

  function chooseAndClose(next: StoredChoice) {
    if (!configured()) return false;
    if (choose(next)) {
      const url = new URL(window.location.href);
      if (url.searchParams.has("cookie_settings")) {
        url.searchParams.delete("cookie_settings");
        window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
      }
      close();
    }
    return true;
  }

  return <CookieContext.Provider value={{ ...analytics, isOpen: open, open: showFrom, configured }}>
    <CampaignPolicy.Provider value={campaignPolicy}>{props.children}</CampaignPolicy.Provider>
    <Show when={open()}>
      <CookiePanel protectedByGpc={protectedByGpc()} choose={chooseAndClose}
        ref={element => { panel = element; }} onEscape={() => { if (trigger) close(); }} />
    </Show>
  </CookieContext.Provider>;
}

export function CookieSettingsButton() {
  const settings = useCookieSettings();
  const { text } = useSiteLanguage();
  const route = useLocation();
  return <form method="get" action={route.pathname} on:submit={event => {
    if (!(event.submitter instanceof HTMLButtonElement)) return;
    event.preventDefault();
    settings.open(event.submitter);
  }}>
    <For each={preservedCookieSettingsParams(route.search)}>{([name, value]) => <input type="hidden" name={name} value={value}/>}</For>
    <input type="hidden" name="cookie_settings" value="1"/>
    <button class="footer-cookie" type="submit" aria-expanded={settings.isOpen()} aria-controls={settings.isOpen() ? "cookie-settings" : undefined}>{text("Cookie settings", "Cookie 設定")}</button>
  </form>;
}
