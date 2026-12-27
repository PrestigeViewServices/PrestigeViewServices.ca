import Link from "next/link";
import { ArrowRight, Check, MessageSquare, Minus, Phone } from "lucide-react";
import { metadata as currentMetadata } from "@/app/winter-packages/page";
import { LeadForm } from "@/components/lead-form";
import { SamImage } from "@/components/sam";
import { Button, Section } from "@/components/ui2";
import { PageIntro } from "@/components/v2/PageIntro";
import { SitePhoto } from "@/components/v2/photos";
import { SixReasons } from "@/components/v2/SixReasons";
import { EquipmentByTown } from "@/components/winter/equipment-by-town";
import { LiveFleetMapSection } from "@/components/winter/live-fleet-map";
import { OfferCountdown } from "@/components/winter/offer-countdown";
import { PackageSelector } from "@/components/winter/package-selector";
import { PortalShowcase } from "@/components/winter/portal-showcase";
import { COMPARISON_ROWS, DRIVEWAY_TIER_DEFS } from "@/lib/content/winter-packages";
import { BUSINESS_REF } from "@/lib/seo";
import { siteConfig } from "@/lib/site";
import { telHref } from "@/lib/v2/brand";
import { WINTER_FAQS, WINTER_HOW_IT_WORKS, WINTER_PROOF, WINTER_TRUST_STRIP } from "@/lib/v2/winter-content";

/**
 * Seasonal snow passes, new design. Shown at "/winter-packages" on a preview
 * device. Metadata is the current page's own, imported, and the search-engine
 * markup below is the same.
 *
 * WHAT IS NEW AND WHAT IS NOT. The frame, the words around it and the photos
 * are the new design. The parts that carry prices and take requests are the
 * current page's own components, used unchanged: the plan picker with its
 * add-ons and save card (PackageSelector), the request form (LeadForm), the
 * offer countdown, the live map, the portal preview and the equipment by town.
 * So every price, every request and where it goes are exactly as today.
 */
export const metadata = currentMetadata;

const SMS = `sms:${siteConfig.phone.replace(/[^0-9+]/g, "")}`;
const linkClass = "font-semibold text-pvs-sky underline underline-offset-4 hover:text-pvs-sky-soft";

function Cell({ value }: { value: boolean | string }) {
  if (value === true) {
    return (
      <>
        <Check aria-hidden className="h-4 w-4 text-pvs-grass" strokeWidth={3} />
        <span className="sr-only">Included</span>
      </>
    );
  }
  if (value === false) {
    return (
      <>
        <Minus aria-hidden className="h-4 w-4 text-pvs-text-faint" />
        <span className="sr-only">Not included</span>
      </>
    );
  }
  return <span>{value}</span>;
}

/** The four passes side by side. The same rows and values as the current table, from lib/content/winter-packages. */
function Comparison() {
  return (
    <Section id="compare" title="Compare all four passes" intro="The difference between tiers is how early we move and how fast you are open again." className="scroll-mt-28">
      {/* On a phone the table scrolls sideways inside its own box, with the feature column pinned. The page itself never does: "relative"
          keeps the hidden words for screen readers inside the box, where they would otherwise widen the page. */}
      <div className="relative -mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
        <table className="w-full min-w-[46rem] border-collapse text-sm">
          <caption className="sr-only">Seasonal snow pass features compared across the Bronze, Silver, Gold, and Platinum tiers.</caption>
          <thead>
            <tr>
              <th scope="col" className="sticky left-0 z-10 bg-pvs-navy-950 p-3 text-left text-xs font-semibold uppercase tracking-wide text-pvs-text-muted">
                Feature
              </th>
              {DRIVEWAY_TIER_DEFS.map((t) => (
                <th key={t.slug} scope="col" className="p-3 text-left text-base font-bold text-pvs-text-strong">
                  <span className="flex items-center gap-2">
                    <span aria-hidden className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: t.accent }} />
                    {t.name}
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {COMPARISON_ROWS.map((row) => (
              <tr key={row.label} className="border-t border-pvs-navy-700">
                <th scope="row" className="sticky left-0 z-10 bg-pvs-navy-950 p-3 text-left font-medium text-pvs-text-muted">
                  {row.label}
                </th>
                {DRIVEWAY_TIER_DEFS.map((t) => (
                  <td key={t.slug} className="p-3 align-top text-pvs-text-body">
                    <Cell value={row.render(t)} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-xs text-pvs-text-muted sm:hidden">Swipe the table sideways to see every tier.</p>
    </Section>
  );
}

export default function V2WinterPackagesPage() {
  // The same two blocks the current page gives search engines. The business
  // itself is declared once, in app/layout.tsx; this only points at it.
  const jsonLd = [
    {
      "@context": "https://schema.org",
      "@type": "Service",
      "@id": `${siteConfig.url}/winter-packages#service`,
      name: "Seasonal Snow Removal Passes",
      description:
        "Flat-rate seasonal snow removal passes for Petawawa and Pembroke driveways. Bronze to Platinum tiers with automatic storm dispatch, plus walkway shovelling pass packs.",
      serviceType: "Snow Removal",
      url: `${siteConfig.url}/winter-packages`,
      provider: BUSINESS_REF,
      areaServed: [
        { "@type": "City", name: "Petawawa" },
        { "@type": "City", name: "Pembroke" },
        { "@type": "AdministrativeArea", name: "Ottawa Valley" },
      ],
      hasOfferCatalog: {
        "@type": "OfferCatalog",
        name: "Seasonal snow passes",
        itemListElement: DRIVEWAY_TIER_DEFS.map((t) => ({
          "@type": "Offer",
          name: `${t.name} seasonal snow pass`,
          description: t.blurb,
          availability: "https://schema.org/InStock",
          url: `${siteConfig.url}/winter-packages#packages`,
        })),
      },
    },
    {
      "@context": "https://schema.org",
      "@type": "FAQPage",
      mainEntity: WINTER_FAQS.map((f) => ({
        "@type": "Question",
        name: f.q,
        acceptedAnswer: { "@type": "Answer", text: f.a },
      })),
    },
  ];

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />

      <PageIntro title="It's a SnowLand in the Valley">
        Seasonal snow passes for Petawawa and Pembroke, one price for the whole winter. Storms trigger us automatically, so you never make a call. Every driveway in Pembroke and Petawawa is cleared by tractor.
      </PageIntro>

      <Section className="!pt-6">
        <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:gap-12">
          <div className="min-w-0">
            <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
              <Button asChild variant="secondary" size="lg" className="border-pvs-sun text-pvs-sun hover:bg-pvs-navy-700">
                <a href="#packages">
                  Choose my package
                  <ArrowRight aria-hidden className="ml-2 h-5 w-5 shrink-0" />
                </a>
              </Button>
              <Button asChild variant="ghost" size="lg">
                <a href={SMS}>
                  <MessageSquare aria-hidden className="mr-2 h-5 w-5 shrink-0 text-pvs-sky" />
                  Text us: {siteConfig.phoneDisplay}
                </a>
              </Button>
            </div>
            <ul className="mt-6 flex flex-col gap-2 font-semibold text-pvs-text-strong">
              {WINTER_TRUST_STRIP.map((label) => (
                <li key={label} className="flex items-start gap-2">
                  <Check aria-hidden className="mt-1 h-4 w-4 shrink-0 text-pvs-grass" strokeWidth={3} />
                  {label}
                </li>
              ))}
            </ul>
          </div>
          <SitePhoto photo="nightPlume" shape="aspect-[4/3]" focus="object-[60%_55%]" eager sizes="(min-width: 1200px) 576px, (min-width: 1024px) 50vw, 100vw" />
        </div>
      </Section>

      <Section title="How it works">
        <ol className="grid gap-x-10 gap-y-6 sm:grid-cols-3">
          {WINTER_HOW_IT_WORKS.map((step, i) => (
            <li key={step.title} className="flex gap-4">
              <span aria-hidden className="mt-1 text-2xl font-extrabold leading-none text-pvs-sun">
                {i + 1}
              </span>
              <div className="min-w-0">
                <h3 className="font-bold text-pvs-text-strong">{step.title}</h3>
                <p className="mt-1 text-pvs-text-muted">{step.body}</p>
              </div>
            </li>
          ))}
        </ol>
      </Section>

      {/* The current page's own working parts, unchanged: prices, picker, request form, map, portal. */}
      <EquipmentByTown />
      <LiveFleetMapSection />
      <PortalShowcase />
      <PackageSelector comparison={<Comparison />} form={<LeadForm id="quote-form" />} />
      <OfferCountdown />

      <Section title="Locally owned, Petawawa based, fully insured">
        <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)] lg:gap-12">
          <div className="min-w-0">
            <dl className="flex flex-col gap-5">
              {WINTER_PROOF.map((p) => (
                <div key={p.title} className="border-t border-pvs-navy-700 pt-4">
                  <dt className="text-lg font-bold text-pvs-text-strong">{p.title}</dt>
                  <dd className="mt-1 text-pvs-text-muted">{p.body}</dd>
                </div>
              ))}
            </dl>
            <p className="mt-6">
              <a href={siteConfig.googleReviewUrl} target="_blank" rel="noopener noreferrer" className={`inline-flex min-h-12 items-center ${linkClass}`}>
                Read our Google reviews
              </a>
            </p>
          </div>
          <SitePhoto photo="aerialStreet" shape="aspect-[4/3] lg:aspect-[3/4]" focus="object-[50%_25%]" sizes="(min-width: 1024px) 352px, 100vw" />
        </div>
      </Section>

      <Section>
        <div className="grid items-center gap-6 sm:grid-cols-[auto_minmax(0,1fr)_auto] sm:gap-8">
          <SamImage pose="hero" size={124} className="mx-auto h-auto w-28" />
          <div className="min-w-0">
            <h2 className="text-xl font-bold text-pvs-text-strong">Sam says: reserve before the routes fill</h2>
            <p className="mt-1 text-pvs-text-muted">Platinum is capped every season so response times hold through a storm. Once a route is full, it closes until next winter.</p>
          </div>
          <Button asChild variant="secondary">
            <a href="#packages">Choose my package</a>
          </Button>
        </div>
      </Section>

      <SixReasons links={false} />

      <Section narrow title="Questions homeowners ask before winter" intro="Straight answers on coverage, triggers, billing, and what happens overnight.">
        <div className="flex flex-col">
          {WINTER_FAQS.map((item) => (
            <details key={item.q} className="group border-b border-pvs-navy-700">
              <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-4 py-3 font-semibold text-pvs-text-strong [&::-webkit-details-marker]:hidden">
                {item.q}
                <span aria-hidden className="shrink-0 text-2xl leading-none text-pvs-sun transition-transform duration-pvs-feedback group-open:rotate-45">
                  +
                </span>
              </summary>
              <p className="pb-4 text-pvs-text-body">{item.a}</p>
            </details>
          ))}
        </div>
      </Section>

      <Section narrow className="text-center">
        <h2 className="text-2xl font-bold text-pvs-text-strong sm:text-[32px] sm:leading-tight">Reserve your driveway. Free quote. No payment today.</h2>
        <p className="mx-auto mt-3 max-w-2xl text-pvs-text-body">
          {siteConfig.tagline}. Serving {siteConfig.serviceArea}.
        </p>
        <div className="mt-6 flex flex-col items-center justify-center gap-3 sm:flex-row sm:flex-wrap">
          <Button asChild variant="secondary" size="lg" className="border-pvs-sun text-pvs-sun hover:bg-pvs-navy-700">
            <a href="#packages">Choose my package</a>
          </Button>
          <Button asChild variant="ghost" size="lg">
            <a href={telHref()}>
              <Phone aria-hidden className="mr-2 h-5 w-5 text-pvs-sky" />
              Call {siteConfig.phoneDisplay}
            </a>
          </Button>
          <Button asChild variant="ghost" size="lg">
            <a href={SMS}>
              <MessageSquare aria-hidden className="mr-2 h-5 w-5 text-pvs-sky" />
              Text us
            </a>
          </Button>
        </div>
        <p className="mt-6 text-pvs-text-muted">
          Looking for the other seasons?{" "}
          <Link href="/services/lawn-mowing" className={linkClass}>
            Lawn and landscaping
          </Link>{" "}
          or{" "}
          <Link href="/services/window-cleaning" className={linkClass}>
            Exterior cleaning
          </Link>
        </p>
      </Section>
    </>
  );
}
