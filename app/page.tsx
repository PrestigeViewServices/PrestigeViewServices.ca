import type { Metadata } from "next";
import { Hero } from "@/components/home/hero";
import { SeasonBanner } from "@/components/home/season-banner";
import { VeteranCallout } from "@/components/home/veteran-callout";
import { TrustMarquee } from "@/components/home/trust-marquee";
import { ServicesOverview } from "@/components/home/services-overview";
import { FallWinterPromo } from "@/components/home/fall-winter-promo";
import { WhyNumberOne } from "@/components/home/why-number-one";
import { OffersBand } from "@/components/home/offers-band";
import { TrustStrip } from "@/components/home/trust-strip";
import { HolidayGreeting } from "@/components/home/holiday-greeting";
import { CrewStrip } from "@/components/home/crew-strip";
import { GalleryStrip } from "@/components/home/gallery-strip";
import { BeforeAfterSection } from "@/components/home/before-after-section";
import { ActionShots } from "@/components/home/action-shots";
import { ReviewsPreview } from "@/components/home/reviews-preview";
import { FaqSection } from "@/components/faq-section";
import { AccountSavingsBanner } from "@/components/account-savings-banner";
import { EquipmentByTown } from "@/components/winter/equipment-by-town";
import { PortalStrip } from "@/components/winter/portal-showcase";
import { FleetShowcase } from "@/components/winter/fleet-showcase";
import { WinterWorkSection } from "@/components/winter/winter-work";
import { QuoteCtaCard } from "@/components/home/quote-cta-card";
import { WeatherWidget } from "@/components/weather/weather-widget";
import { PropertyTour } from "@/components/property-tour";
import { Reveal } from "@/components/ui/reveal";
import { homeFaqs } from "@/lib/content/faq";
import { getSiteContent } from "@/lib/site-content";
import { holidayGreeting } from "@/lib/content/holiday";
import { seasonFor } from "@/lib/v2/season";
import { openGraphFor } from "@/lib/seo";

export const metadata: Metadata = {
  title:
    "Snow Removal in Petawawa & Pembroke | Prestige View Services",
  description:
    "Snow removal by tractor in Petawawa & Pembroke, plus junk removal and property cleanouts all winter. Live tractor map. Free quote in one business day.",
  alternates: { canonical: "/" },
  openGraph: openGraphFor({
    path: "/",
    title:
      "Seasonal Snow Removal, Petawawa & Pembroke | Prestige View Services",
    description:
      "Seasonal snow removal, junk removal and property cleanouts from one local, veteran-operated crew. Military & veteran discount. Free quotes in one business day.",
  }),
};

// Owner-edited content (hero, banner, offers, the 5% account push) must
// show up as soon as it's saved — never frozen into a build.
export const dynamic = "force-dynamic";

export default async function HomePage() {
  const content = await getSiteContent();
  // Holiday greeting switches itself on Dec 1 and off after Jan 2
  // (lib/content/holiday.ts). This page is dynamic, so it is read per visit.
  const holiday = holidayGreeting();
  return (
    <>
      <SeasonBanner holidayLine={holiday?.bannerLine} />
      <Hero content={content.hero} holidayChip={holiday?.chip} />
      <TrustMarquee />
      <PropertyTour season={seasonFor()} />
      <Reveal>
        <HolidayGreeting />
      </Reveal>
      <WeatherWidget id="weather" />
      <Reveal>
        <FallWinterPromo />
      </Reveal>
      <Reveal>
        <WhyNumberOne />
      </Reveal>
      <Reveal>
        <FleetShowcase id="fleet" />
      </Reveal>
      <Reveal>
        <EquipmentByTown
          id="snow-equipment"
          eyebrow="Snow removal, town by town"
          title="Tractors on every route. Pembroke and Petawawa."
          description="Every driveway on our routes is cleared by tractor. Here is what clears yours this season."
        />
      </Reveal>
      <Reveal>
        <WinterWorkSection id="winter-work" />
      </Reveal>
      <Reveal>
        <CrewStrip />
      </Reveal>
      <Reveal>
        <PortalStrip />
      </Reveal>
      <Reveal>
        <ServicesOverview />
      </Reveal>
      <Reveal delay={60}>
        <VeteranCallout />
      </Reveal>
      <Reveal>
        <OffersBand />
      </Reveal>
      <Reveal>
        <section className="container-max py-4">
          <AccountSavingsBanner />
        </section>
      </Reveal>
      <Reveal>
        <TrustStrip />
      </Reveal>
      <Reveal>
        <GalleryStrip />
      </Reveal>
      <Reveal delay={60}>
        <BeforeAfterSection />
      </Reveal>
      <Reveal>
        <ActionShots />
      </Reveal>
      <Reveal>
        <ReviewsPreview />
      </Reveal>
      <Reveal>
        <FaqSection
          items={homeFaqs}
          eyebrow="Questions Petawawa & Pembroke Homeowners Ask"
          title="Frequently Asked Questions"
          description="Quick answers about how PVS books, prices, and shows up across the Ottawa Valley."
        />
      </Reveal>
      <Reveal>
        <section className="container-max pb-20">
          <div className="grid items-center gap-8 overflow-hidden rounded-3xl border border-sky-400/20 bg-gradient-to-br from-blue-950 via-slate-900 to-amber-950/40 p-6 sm:p-10 lg:grid-cols-2">
            <div>
              <p className="eyebrow text-sky-300">Winter is here</p>
              <h2 className="heading-section mt-3 text-balance text-white">
                Snow, hauling, or a job on your list. One crew covers it.
              </h2>
              <p className="mt-4 text-base leading-relaxed text-sky-100/80">
                Snow routes are capped so response times hold through every
                storm, and we add homes mid-season when a route has room.
                Junk removal, cleanouts and winter jobs are booking now
                between storms. Tell us what you need and we will quote it
                within one business day.
              </p>
            </div>
            <QuoteCtaCard
              id="home-quote"
              title="Get my free quote"
              subtitle="No payment today. No obligation."
            />
          </div>
        </section>
      </Reveal>
    </>
  );
}
