import Link from "next/link";
import { notFound } from "next/navigation";
import { generateMetadata, generateStaticParams } from "@/app/services/[slug]/[area]/page";
import { PhotoCta } from "@/components/photos";
import { Section } from "@/components/ui2";
import { ClosingCall } from "@/components/v2/PageIntro";
import { ServicePhotos } from "@/components/v2/ServicePhotos";
import { BackLink, GarrisonDiscount, LinkPills, LinkRows, PageHeading, Paragraphs, PlaceList, Questions, QuoteAndCall, TickList, TownSnow, quietLink } from "@/components/v2/TownParts";
import { SITE_PHOTOS, SitePhoto } from "@/components/v2/photos";
import { getLocalCopy } from "@/lib/content/local-copy";
import { areasListedForService, getServiceArea, isSnowService, serviceAreas, serviceOfferedInArea } from "@/lib/content/service-areas";
import { getService } from "@/lib/content/services";
import { getGalleryForService } from "@/lib/content/work-categories";
import { PHOTO_SERVICES } from "@/lib/photos/manifest";
import { BUSINESS_REF } from "@/lib/seo";
import { siteConfig } from "@/lib/site";
import { photoPlanFor, photosForPlan } from "@/lib/v2/service-photos";
import { placesIn, plain, plainFaqs, plainList, turnTo } from "@/lib/v2/town-content";

/**
 * One service in one town, new design. Shown at "/services/<service>/<town>"
 * on a preview device.
 *
 * The list of pages, the title, the description, the canonical address and
 * Open Graph are the current page's own functions, and the search-engine
 * markup is the same (tests/v2-towns.test.ts compares them for every page).
 * The words are the current page's, shortened in lib/v2/town-content.ts
 * and less its line about weekly crews and kilometres (docs/decisions/site.md).
 *
 * A page with no words of its own for the town stays short: what you get,
 * where, photos, and the way to the full service page.
 */
export { generateMetadata, generateStaticParams };

export default async function V2ServiceInTownPage(props: { params: Promise<{ slug: string; area: string }> }) {
  const params = await props.params;
  const service = getService(params.slug);
  const area = getServiceArea(params.area);
  if (!service || !area) notFound();
  if (!serviceOfferedInArea(service.slug, area)) notFound();

  const snow = isSnowService(service.slug);
  const local = getLocalCopy(service.slug, area.slug);
  const faqs = plainFaqs(local?.faqs);
  const places = placesIn(area);
  const gallery = getGalleryForService(service.slug);

  const plan = photoPlanFor(service.slug);
  const label = plan ? PHOTO_SERVICES.find((s) => s.slug === plan.from)?.label ?? service.name : service.name;
  const photos = plan
    ? turnTo(photosForPlan(plan, SITE_PHOTOS[plan.hero], 100).photos, serviceAreas.findIndex((a) => a.slug === area.slug), 3)
    : [];

  const otherServices = area.topServices
    .filter((slug) => slug !== service.slug)
    .map((slug) => getService(slug))
    .filter((s): s is NonNullable<typeof s> => Boolean(s))
    .slice(0, 4);
  const otherTowns = areasListedForService(service.slug)
    .filter((a) => a.slug !== area.slug)
    .slice(0, 6);

  const jsonLd = [
    {
      "@context": "https://schema.org",
      "@type": "Service",
      "@id": `${siteConfig.url}/services/${service.slug}/${area.slug}#service`,
      name: `${service.name} in ${area.name}`,
      description: service.shortDescription,
      serviceType: service.name,
      // The business is declared once, in app/layout.tsx.
      provider: BUSINESS_REF,
      areaServed: {
        "@type": "City",
        name: area.name,
        address: { "@type": "PostalAddress", addressLocality: area.name, addressRegion: area.region, addressCountry: "CA" },
      },
      offers: {
        "@type": "Offer",
        availability: "https://schema.org/InStock",
        priceCurrency: "CAD",
        url: `${siteConfig.url}/quote?service=${service.slug}&area=${area.slug}`,
      },
    },
    ...(local?.faqs && local.faqs.length > 0
      ? [
          {
            "@context": "https://schema.org",
            "@type": "FAQPage",
            mainEntity: local.faqs.map((f) => ({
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
        { "@type": "ListItem", position: 2, name: "Services", item: `${siteConfig.url}/services` },
        { "@type": "ListItem", position: 3, name: service.name, item: `${siteConfig.url}/services/${service.slug}` },
        { "@type": "ListItem", position: 4, name: area.name, item: `${siteConfig.url}/services/${service.slug}/${area.slug}` },
      ],
    },
  ];

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />

      <Section className="!pb-8 !pt-6">
        <BackLink href={`/services/${service.slug}`}>All about {service.name.toLowerCase()}</BackLink>
        <div className="mt-2 grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:gap-12">
          <div className="min-w-0">
            <PageHeading>
              {service.name} in {area.name}
            </PageHeading>
            <p className="mt-3 max-w-2xl text-lg text-pvs-text-body">{plain(service.shortDescription)}</p>
            <QuoteAndCall href={`/quote?service=${service.slug}&area=${area.slug}`} label={`Free ${area.name} quote`} />
          </div>
          {plan ? <SitePhoto photo={plan.hero} shape="aspect-[4/3]" focus={plan.focus} eager sizes="(min-width: 1200px) 576px, (min-width: 1024px) 50vw, 100vw" /> : null}
        </div>
      </Section>

      {local ? (
        <Section className="!py-6">
          <Paragraphs items={plainList(local.intro)} />
        </Section>
      ) : null}

      {area.slug === "petawawa" ? (
        <Section className="!py-6">
          <GarrisonDiscount title="Military & veteran discount in Petawawa." on={service.name.toLowerCase()} />
        </Section>
      ) : null}

      {snow ? (
        <Section className="!py-8">
          <TownSnow area={area} detail="full" />
        </Section>
      ) : null}

      <Section className="!py-8 sm:!py-10">
        <div className="grid gap-10 md:grid-cols-2 md:gap-16">
          <TickList title="What you get" items={plainList(service.features)} />
          <PlaceList title={`Where we work in ${area.name}`} places={places} />
        </div>
      </Section>

      {faqs.length ? (
        <Section narrow className="!py-8 sm:!py-10" title={`${service.name} in ${area.name}, common questions`}>
          <Questions items={faqs} />
        </Section>
      ) : null}

      {plan && photos.length ? (
        <Section className="!py-8 sm:!py-10" title={plan.own ? "From our own jobs" : `Photos from our ${label.toLowerCase()} jobs`} intro="Real PVS work from across the Valley, not sorted by town.">
          <ServicePhotos pairs={[]} photos={photos} service={plan.from} serviceLabel={label} />
          <div className="mt-6 flex flex-wrap items-center gap-x-6 gap-y-3">
            {plan.own ? <PhotoCta service={plan.from} id={`service-${service.slug}-${area.slug}`} from="photo" serviceLabel={service.name} /> : null}
            {gallery ? (
              <Link href={`/our-work/${gallery.slug}`} className={quietLink}>
                View full gallery
              </Link>
            ) : null}
          </div>
        </Section>
      ) : null}

      {otherServices.length ? (
        <Section className="!py-8 sm:!py-10" title={`Other services in ${area.name}`}>
          <LinkRows items={otherServices.map((s) => ({ href: `/services/${s.slug}/${area.slug}`, title: `${s.name} in ${area.name}`, text: plain(s.shortDescription) }))} />
          <p className="mt-3">
            <Link href={`/service-areas/${area.slug}`} className={quietLink}>
              Everything we do in {area.name}
            </Link>
          </p>
        </Section>
      ) : null}

      {otherTowns.length ? (
        <Section className="!py-8 sm:!py-10" title="In other towns">
          <LinkPills items={otherTowns.map((a) => ({ href: `/services/${service.slug}/${a.slug}`, title: `${service.name} in ${a.name}` }))} />
        </Section>
      ) : null}

      <ClosingCall />
    </>
  );
}
