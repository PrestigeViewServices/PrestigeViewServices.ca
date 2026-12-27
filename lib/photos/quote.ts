/**
 * The "Get this done at my home" link under every photo.
 *
 * It is only a link to the quote page with the service named in the address.
 * Nothing is created by pressing it; the lead is made by the quote form.
 */
import type { PhotoService } from "./manifest";

export const PHOTO_CTA_LABEL = "Get this done at my home";

/** "/quote?service=gutter-cleaning". No service: plain "/quote". */
export function quoteHref(service: PhotoService | null | undefined): string {
  return service ? `/quote?service=${encodeURIComponent(service)}` : "/quote";
}

export type QuoteClick = {
  service: PhotoService | null;
  /** What was pressed from. */
  from: "photo" | "pair" | "reveal" | "viewer";
  /** Photo or pair id. */
  id: string;
};

/**
 * The site had no event for quote clicks when this was written (Google
 * Analytics only counts page views, see components/analytics). This sends a
 * plain GA4 event named "quote_click" when Google Analytics is loaded, and
 * does nothing otherwise. No personal data: a service slug and a photo id.
 */
export function quoteClickEvent(click: QuoteClick): { name: "quote_click"; params: Record<string, string> } {
  return {
    name: "quote_click",
    params: {
      service: click.service ?? "none",
      link_source: click.from,
      photo_id: click.id,
    },
  };
}

export function trackQuoteClick(click: QuoteClick): void {
  if (typeof window === "undefined") return;
  const gtag = (window as unknown as { gtag?: (...args: unknown[]) => void }).gtag;
  if (typeof gtag !== "function") return;
  const event = quoteClickEvent(click);
  try {
    gtag("event", event.name, event.params);
  } catch {
    // Analytics must never break a link.
  }
}
