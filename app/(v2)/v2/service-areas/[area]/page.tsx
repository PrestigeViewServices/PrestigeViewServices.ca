import { notFound } from "next/navigation";
import { generateMetadata, generateStaticParams } from "@/app/service-areas/[area]/page";
import { Section } from "@/components/ui2";
import { ClosingCall } from "@/components/v2/PageIntro";
import { BackLink, GarrisonDiscount, LinkPills, LinkRows, PageHeading, Paragraphs, PlaceList, Questions, QuoteAndCall, TickList, TownSnow } from "@/components/v2/TownParts";
import { SitePhoto, type SitePhotoKey } from "@/components/v2/photos";
import { getServiceArea, serviceInAreaHref, serviceOfferedInArea } from "@/lib/content/service-areas";
import { getService } from "@/lib/content/services";
import { BUSINESS_REF } from "@/lib/seo";
import { siteConfig } from "@/lib/site";
import { placesIn, plain, plainFaqs, plainList } from "@/lib/v2/town-content";

/**
 * One town, new design. Shown at "/service-areas/<town>" on a preview device.
 *
 * The list of pages, the title, the description, the canonical address and
 * Open Graph are the current page's own functions, and the search-engine
 * markup is the same (tests/v2-towns.test.ts compares them for every town).
 * The words are the current page's, shortened in lib/v2/town-content.ts.
 *
 * Three towns have no local notes or questions yet (docs/decisions/site.md).
 * Their pages are short on purpose: nothing is filled in for them.
 */
export { generateMetadata, generateStaticParams };

/** The current page's list: every service with a link on every town page. Snow is added where it is offered. */
const CORE_SERVICE_SLUGS = ["window-cleaning", "gutter-cleaning", "pressure-washing", "house-washing", "lawn-mowing", "hedge-trimming", "landscaping-services", "snow-removal"];

/** A different photo for each town, of work that town's page lists. The photos are not of the town, and nothing says they are. */
const TOWN_PHOTO: Record<string, { photo: SitePhotoKey; focus?: string }> = {
  petawawa: { photo: "crew" },
  pembroke: { photo: "windowLadder", focus: "object-[50%_38%]" },
  "laurentian-valley": { photo: "hedgeCrew", focus: "object-[50%_30%]" },
  "deep-river": { photo: "roofGutter", focus: "object-[65%_50%]" },
  "chalk-river": { photo: "lawnStripes", focus: "object-[50%_60%]" },
  cobden: { photo: "deckWashed", focus: "object-[50%_70%]" },
  renfrew: { photo: "sidingAfter", focus: "object-[50%_40%]" },
  arnprior: { photo: "squeegee" },
  eganville: { photo: "fenceMower", focus: "object-[50%_58%]" },
};

export default async function V2TownPage(props: { params: Promise<{ area: string }> }) {
  const params = await props.params;
  const area = getServiceArea(params.area);
  if (!area) notFound();

  const named = (slug: string) => getService(slug);
  const link = (slug: string) => {
    const service = named(slug);
    return service ? [{ href: serviceInAreaHref(slug, area), title: `${service.name} in ${area.name}`, text: plain(service.shortDescription) }] : [];
  };
  const main = area.topServices.flatMap(link);
  const more = CORE_SERVICE_SLUGS.filter((slug) => !area.topServices.includes(slug) && serviceOfferedInArea(slug, area)).flatMap(link);

  const notes = plainList(area.localNotes);
  const faqs = plainFaqs(area.faqs);
  const places = placesIn(area);
  const picked = TOWN_PHOTO[area.slug] ?? { photo: "crew" as const };

  const jsonLd = [
    {
      "@context": "https://schema.org",
      "@type": "Service",
      "@id": `${siteConfig.url}/service-areas/${area.slug}#service`,
      name: area.tagline,
      description: area.intro,
      url: `${siteConfig.url}/service-areas/${area.slug}`,
      // The business is declared once, in app/layout.tsx. The town is a place PVS serves, not an office.
      provider: BUSINESS_REF,
      areaServed: {
        "@type": "City",
        name: area.name,
        address: { "@type": "PostalAddress", addressRegion: area.region, addressCountry: "CA" },
        geo: { "@type": "GeoCoordinates", latitude: area.geo.lat, longitude: area.geo.lng },
      },
    },
    ...(area.faqs && area.faqs.length > 0
      ? [
          {
            "@context": "https://schema.org",
            "@type": "FAQPage",
            mainEntity: area.faqs.map((f) => ({
              "@type": "Question",
              name: f.q,
              acceptedAnswer: { "@type": "Answer", text: f.a },
            })),
          },
        ]
      : []),
    {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Home", item: siteConfig.url },
        { "@type": "ListItem", position: 2, name: "Service Areas", item: `${siteConfig.url}/service-areas` },
        { "@type": "ListItem", position: 3, name: area.name, item: `${siteConfig.url}/service-areas/${area.slug}` },
      ],
    },
  ];

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />

      <Section className="!pb-8 !pt-6">
        <BackLink href="/service-areas">All service areas</BackLink>
        <div className="mt-2 grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:gap-12">
          <div className="min-w-0">
            <PageHeading>{plain(area.tagline)}</PageHeading>
            <p className="mt-3 max-w-2xl text-lg text-pvs-text-body">{plain(area.intro)}</p>
            <QuoteAndCall href={`/quote?area=${area.slug}`} label={`Free ${area.name} quote`} />
          </div>
          <SitePhoto photo={picked.photo} focus={picked.focus} shape="aspect-[4/3]" eager sizes="(min-width: 1200px) 576px, (min-width: 1024px) 50vw, 100vw" />
        </div>
      </Section>

      {area.slug === "petawawa" ? (
        <Section className="!py-6">
          <GarrisonDiscount title="Garrison Petawawa: your discount lives here." on="every service, from windows to snow" />
        </Section>
      ) : null}

      {/* With notes: the notes, and the two lists beside them. Without: the two lists side by side. */}
      <Section className="!py-8 sm:!py-10">
        {notes.length ? (
          <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)] lg:gap-16">
            <Paragraphs items={notes} />
            <div className="flex flex-col gap-8">
              <TickList title={`PVS in ${area.name}`} items={plainList(area.whyHere)} />
              <PlaceList title={`Where we work in ${area.name}`} places={places} />
            </div>
          </div>
        ) : (
          <div className="grid gap-10 md:grid-cols-2 md:gap-16">
            <TickList title={`PVS in ${area.name}`} items={plainList(area.whyHere)} />
            <PlaceList title={`Where we work in ${area.name}`} places={places} />
          </div>
        )}
      </Section>

      {area.snowStatus ? (
        <Section className="!py-8">
          <TownSnow area={area} detail="short" />
        </Section>
      ) : null}

      <Section title={`Services in ${area.name}`} className="!py-8 sm:!py-10">
        <LinkRows items={main} />
        {more.length ? (
          <div className="mt-8">
            <h3 className="mb-3 text-lg font-bold text-pvs-text-strong">Also in {area.name}</h3>
            <LinkPills items={more} />
          </div>
        ) : null}
      </Section>

      {faqs.length ? (
        <Section narrow title={`Questions from ${area.name}`}>
          <Questions items={faqs} />
        </Section>
      ) : null}

      <ClosingCall />
    </>
  );
}
