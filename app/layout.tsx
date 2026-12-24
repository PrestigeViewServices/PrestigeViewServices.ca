import type { Metadata } from "next";
import { Inter, Sora } from "next/font/google";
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
import { HideOnAdmin, HideOnPrivateLinks } from "@/components/site-chrome";
import { SnowStatusBar } from "@/components/weather/snow-status-bar";
import { siteConfig } from "@/lib/site";
import { services } from "@/lib/content/services";
import { serviceAreas } from "@/lib/content/service-areas";
import "./globals.css";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

// Display/heading face, geometric, premium, modern. Paired with Inter body.
const sora = Sora({
  subsets: ["latin"],
  variable: "--font-sora",
  display: "swap",
  weight: ["500", "600", "700", "800"],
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
  openGraph: {
    type: "website",
    locale: "en_CA",
    url: siteConfig.url,
    title: `${siteConfig.name}, ${siteConfig.tagline}`,
    description: siteConfig.description,
    siteName: siteConfig.name,
    images: [
      {
        url: "/images/og-default.png",
        width: 1200,
        height: 630,
        alt: `${siteConfig.name}, ${siteConfig.tagline}`,
      },
    ],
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
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "LocalBusiness",
    name: siteConfig.name,
    description: siteConfig.description,
    url: siteConfig.url,
    telephone: siteConfig.phone,
    email: siteConfig.email,
    image: `${siteConfig.url}/images/og-default.png`,
    logo: `${siteConfig.url}/images/logo.png`,
    priceRange: "$$",
    areaServed: [
      ...serviceAreas.map((a) => ({
        "@type": "City",
        name: a.name,
        address: {
          "@type": "PostalAddress",
          addressRegion: a.region,
          addressCountry: "CA",
        },
      })),
      { "@type": "AdministrativeArea", name: "Ottawa Valley" },
    ],
    geo: {
      "@type": "GeoCoordinates",
      latitude: 45.8956,
      longitude: -77.2814,
    },
    address: {
      "@type": "PostalAddress",
      streetAddress: siteConfig.address.streetAddress,
      addressLocality: siteConfig.address.locality,
      addressRegion: siteConfig.address.region,
      addressCountry: siteConfig.address.country,
    },
    openingHours: "Mo-Fr 08:00-17:00",
    hasOfferCatalog: {
      "@type": "OfferCatalog",
      name: "Property Care Services",
      itemListElement: services.map((s) => ({
        "@type": "Offer",
        itemOffered: {
          "@type": "Service",
          name: s.name,
          description: s.shortDescription,
        },
      })),
    },
    // AggregateRating + review JSON-LD removed. Per Google's rich-result
    // policy, fabricated review data violates structured-data guidelines.
    // Once Trustindex (or the Places API) exposes real review counts +
    // ratings, we can re-add these blocks driven from the live data.
    sameAs: [siteConfig.social.facebook, siteConfig.social.instagram],
  };

  const tree = (
    <html
      lang="en"
      className={`${inter.variable} ${sora.variable}`}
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
          {children}
        </main>
        <HideOnAdmin>
          <Footer />
          <OfferModal />
          <StickyCta />
        </HideOnAdmin>

        {/* Analytics, providers self-disable when their env vars are unset */}
        {/* Never on secret-link pages (a client's quote): the address is the key. */}
        <HideOnPrivateLinks>
          {/* Its script only exists on Vercel. */}
          {process.env.VERCEL ? <VercelAnalytics /> : null}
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
