import type { Metadata } from "next";
import localFont from "next/font/local";
import { Analytics as VercelAnalytics } from "@vercel/analytics/react";
import { TrackPageview } from "@/components/track-pageview";
// NOTE: auth is fully in-house (lib/admin-session.ts + lib/customer-auth.ts);
// no auth provider wraps the tree.
import { Header } from "@/components/header";
import { Footer } from "@/components/footer";
import { OfferModal } from "@/components/offer-modal";
import { StickyCta } from "@/components/sticky-cta";
import { ScrollProgress } from "@/components/scroll-progress";
import { SeasonAmbience } from "@/components/season-ambience";
import { GoogleAnalytics } from "@/components/analytics/google-analytics";
import { MetaPixel } from "@/components/analytics/meta-pixel";
import { PageSlot } from "@/components/page-slot";
import { HideOnAdmin, HideOnPrivateLinks } from "@/components/site-chrome";
import { SnowStatusBar } from "@/components/weather/snow-status-bar";
import { siteConfig } from "@/lib/site";
import { DEFAULT_OG_IMAGE, businessJsonLd } from "@/lib/seo";
import "./globals.css";
import "@/styles/property-tour.css";

// The font files are kept in app/fonts, not fetched from Google while the
// site builds: one bad reply from Google stopped a build on 2026-12-27.
// They are Google's own Latin files, which include the French accents.
const inter = localFont({
  src: "./fonts/inter-latin.woff2",
  weight: "100 900",
  variable: "--font-inter",
  display: "swap",
});

// Display/heading face: tall, narrow and bold, like lettering on a truck
// door. Paired with Inter body.
const display = localFont({
  src: [
    { path: "./fonts/barlow-condensed-500-latin.woff2", weight: "500" },
    { path: "./fonts/barlow-condensed-600-latin.woff2", weight: "600" },
    { path: "./fonts/barlow-condensed-700-latin.woff2", weight: "700" },
    { path: "./fonts/barlow-condensed-800-latin.woff2", weight: "800" },
  ],
  variable: "--font-display",
  display: "swap",
});

// The previous heading face. Only the crew screens still use it (font-crew),
// so they look the way the crews know them. Not preloaded: public pages never
// download it.
const sora = localFont({
  src: "./fonts/sora-latin.woff2",
  weight: "500 800",
  variable: "--font-sora",
  display: "swap",
  preload: false,
});

export const metadata: Metadata = {
  metadataBase: new URL(siteConfig.url),
  title: {
    default: `${siteConfig.name}, ${siteConfig.tagline}`,
    template: `%s · ${siteConfig.shortName}`,
  },
  description: siteConfig.description,
  keywords: [
    "snow removal Pembroke",
    "snow removal Ottawa Valley",
    "junk removal Petawawa",
    "junk removal Pembroke",
    "property cleanouts Ottawa Valley",
    "lawn care Petawawa",
    "lawn mowing Pembroke",
    "window cleaning Petawawa",
    "window cleaning Pembroke",
    "gutter cleaning Ottawa Valley",
    "pressure washing Petawawa",
    "property maintenance Petawawa",
  ],
  authors: [{ name: siteConfig.name }],
  // Site-wide fallback for pages with no openGraph of their own. It carries
  // no `url` on purpose: a page that inherits this block would otherwise
  // tell Facebook/LinkedIn its address is the home page. Pages that set
  // their own openGraph REPLACE this whole block, so build theirs with
  // openGraphFor (lib/seo.ts) to keep the share image and site name.
  openGraph: {
    type: "website",
    locale: "en_CA",
    title: `${siteConfig.name}, ${siteConfig.tagline}`,
    description: siteConfig.description,
    siteName: siteConfig.name,
    images: [DEFAULT_OG_IMAGE],
  },
  twitter: {
    card: "summary_large_image",
    title: siteConfig.name,
    description: siteConfig.description,
    images: ["/images/og-default.png"],
  },
  robots: {
    index: true,
    follow: true,
  },
  verification: {
    // Pasted from Google Search Console → Settings → Ownership → HTML tag.
    // Set GOOGLE_SITE_VERIFICATION in .env.local + Vercel env. When unset,
    // Next.js simply omits the meta tag.
    google: process.env.GOOGLE_SITE_VERIFICATION || undefined,
    // Bing Webmaster Tools verification (Settings → Site Owner Verification
    // → Meta tag). Set BING_SITE_VERIFICATION when ready.
    other: {
      "msvalidate.01": process.env.BING_SITE_VERIFICATION || "",
    },
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // THE business node, the only place the business is described. Every
  // other page refers to it by its @id instead of declaring a second one.
  const jsonLd = businessJsonLd();

  const tree = (
    <html
      lang="en"
      className={`${inter.variable} ${display.variable} ${sora.variable}`}
      suppressHydrationWarning
    >
      <body className="min-h-screen flex flex-col">
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
        />
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-md focus:bg-primary focus:px-3 focus:py-2 focus:text-sm focus:font-medium focus:text-white"
        >
          Skip to content
        </a>
        {/* Public marketing chrome. /admin is a standalone app with its own
            shell (app/admin/layout.tsx), so all of this is skipped there. */}
        <HideOnAdmin>
          <ScrollProgress />
          {/* Winter snow drift behind every public page */}
          <SeasonAmbience />
          <Header />
          {/* Storm update strip, only while a snow event is active */}
          <SnowStatusBar />
        </HideOnAdmin>
        <main id="main" className="flex-1">
          {/* Not decoration: see components/page-slot.tsx (React error 418) */}
          <PageSlot>{children}</PageSlot>
        </main>
        <HideOnAdmin>
          <Footer />
          <OfferModal />
          <StickyCta />
        </HideOnAdmin>

        {/* Analytics, providers self-disable when their env vars are unset */}
        {/* Never on secret-link pages (a client's quote): the address is the key. */}
        <HideOnPrivateLinks>
          <VercelAnalytics />
          <GoogleAnalytics />
          <MetaPixel />
          {/* First-party page views → our own DB, feeds /admin/traffic */}
          <TrackPageview />
        </HideOnPrivateLinks>
      </body>
    </html>
  );

  return tree;
}
