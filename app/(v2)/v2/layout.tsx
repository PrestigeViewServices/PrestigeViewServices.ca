import type { Metadata } from "next";
// The new design's own rules, all scoped to [data-ui="v2"]. Loaded here, not
// in globals.css, so no existing page loads a byte of them.
import "@/styles/pvs-v2.css";
import { Footer } from "@/components/v2/Footer";
import { Header } from "@/components/v2/Header";
import { PreviewBadge } from "@/components/v2/PreviewBadge";
import { v2LayoutMetadata } from "@/lib/ui-v2";

/**
 * The shell of the new design (ui_v2). Every page under app/(v2)/v2 renders
 * inside it; the old header, footer, pop-up and sticky bar step aside for
 * this route group (components/site-chrome.tsx).
 *
 * These pages are reached at their REAL addresses, never at /v2: through
 * middleware.ts on a preview device, through next.config.js rewrites once
 * switched on for everyone (see lib/ui-v2.ts). While PVS_UI_V2 is off they are a private
 * preview and are kept out of search engines; do not set `robots` in a page
 * under here, this layout handles it.
 *
 * Static on purpose: nothing here reads cookies or headers, so every new
 * page can be prerendered. The Preview badge works in the browser.
 */
export const metadata: Metadata = v2LayoutMetadata();

export default function V2Layout({ children }: { children: React.ReactNode }) {
  return (
    <div data-ui="v2" className="pvs-v2-root">
      <Header />
      <div className="flex-1">{children}</div>
      <Footer />
      <PreviewBadge />
    </div>
  );
}
