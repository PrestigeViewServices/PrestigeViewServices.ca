import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ArrowRight, MapPin, Check, Medal, Snowflake } from "lucide-react";
import {
  HOME_TOWNS_NOTE,
  isHomeTown,
  serviceAreas,
  getServiceArea,
  serviceInAreaHref,
  serviceOfferedInArea,
} from "@/lib/content/service-areas";
import { services, getService } from "@/lib/content/services";
import { getGalleryForService } from "@/lib/content/work-categories";
import Image from "next/image";
import { SectionHeading } from "@/components/section-heading";
import { Button } from "@/components/ui/button";
import { FaqSection } from "@/components/faq-section";
import { CtaBand } from "@/components/cta-band";
import { siteConfig } from "@/lib/site";
import { snowTown } from "@/lib/content/snow-coverage";
import { BUSINESS_REF, openGraphFor } from "@/lib/seo";

/**
 * The core services every town hub links out to (service-in-town pages).
 * Snow removal is NOT in this list, it's appended per-town only where
 * serviceOfferedInArea says the page exists (Petawawa active, Pembroke
 * expanding).
 */
const CORE_SERVICE_SLUGS = [
  "window-cleaning",
  "gutter-cleaning",
  "pressure-washing",
  "house-washing",
  "lawn-mowing",
  "hedge-trimming",
  "landscaping-services",
];

type Params = { area: string };

export function generateStaticParams() {
  return serviceAreas.map((a) => ({ area: a.slug }));
}

export async function generateMetadata(
  props: {
    params: Promise<Params>;
  }
): Promise<Metadata> {
  const params = await props.params;
  const area = getServiceArea(params.area);
  if (!area) return {};
  const title = area.snowStatus
    ? `${area.name} Property Care · Lawn, Window & Snow Services`
    : `${area.name} Property Care · Window, Gutter & Exterior Services`;
  const description = `${area.intro} Free quote within one business day.`;
  return {
    title,
    description,
    alternates: { canonical: `/service-areas/${area.slug}` },
    openGraph: openGraphFor({
      path: `/service-areas/${area.slug}`,
      title: `${area.name} ${siteConfig.shortName} Property Care`,
      description,
    }),
  };
}

export default async function ServiceAreaPage(
  props: {
    params: Promise<Params>;
  }
) {
  const params = await props.params;
  const area = getServiceArea(params.area);
  if (!area) notFound();
  const snowLocal = area.snowStatus ? snowTown(area.slug) : undefined;

  const topServices = area.topServices
    .map((slug) => getService(slug))
    .filter((s): s is NonNullable<typeof s> => Boolean(s));

  // Every service with a dedicated page for this town. Snow removal is
  // listed wherever it is offered, whether or not it is a top service here.
  const coreSlugs = [...CORE_SERVICE_SLUGS, "snow-removal"].filter((slug) =>
    serviceOfferedInArea(slug, area)
  );
  const coreServices = coreSlugs
    .map((slug) => getService(slug))
    .filter((s): s is NonNullable<typeof s> => Boolean(s));

  const isPetawawa = area.slug === "petawawa";

  // Representative photo: the gallery of this town's top service.
  const heroPhoto = getGalleryForService(area.topServices[0])?.photos[0];

  // The town is a place we SERVE, not an office. So this is a Service that
  // points at the one business (declared in app/layout.tsx) and names the
  // town as its areaServed. A LocalBusiness per town, each with that town's
  // locality and coordinates, told Google we had an office in every town.
  const jsonLd = [
    {
      "@context": "https://schema.org",
      "@type": "Service",
      "@id": `${siteConfig.url}/service-areas/${area.slug}#service`,
      name: area.tagline,
      description: area.intro,
      url: `${siteConfig.url}/service-areas/${area.slug}`,
      provider: BUSINESS_REF,
      areaServed: {
        "@type": "City",
        name: area.name,
        address: {
          "@type": "PostalAddress",
          addressRegion: area.region,
          addressCountry: "CA",
        },
        geo: {
          "@type": "GeoCoordinates",
          latitude: area.geo.lat,
          longitude: area.geo.lng,
        },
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
        {
          "@type": "ListItem",
          position: 1,
          name: "Home",
          item: siteConfig.url,
        },
        {
          "@type": "ListItem",
          position: 2,
          name: "Service Areas",
          item: `${siteConfig.url}/service-areas`,
        },
        {
          "@type": "ListItem",
          position: 3,
          name: area.name,
          item: `${siteConfig.url}/service-areas/${area.slug}`,
        },
      ],
    },
  ];

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />

      <section className="container-max pt-14 sm:pt-20 pb-2">
        <Link
          href="/service-areas"
          className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors"
        >
          <ArrowLeft className="h-4 w-4" />
          All Service Areas
        </Link>

        <div className="mt-6 grid items-start gap-8 lg:grid-cols-[1.2fr_1fr]">
          <div>
            <p className="eyebrow text-primary mb-3 inline-flex items-center gap-1.5">
              <MapPin className="h-3.5 w-3.5" />
              {area.name}, {area.region} · Ottawa Valley
            </p>
            <h1 className="heading-section text-balance">{area.tagline}</h1>
            <p className="mt-4 max-w-2xl text-base sm:text-lg text-muted-foreground leading-relaxed">
              {area.intro}
            </p>
            <div className="mt-7 flex flex-wrap gap-3">
              <Button asChild size="lg" className="h-auto min-h-12 whitespace-normal px-6 py-2 text-center sm:px-8">
                <Link href={`/quote?area=${area.slug}`}>
                  Get a Free {area.name} Quote
                  <ArrowRight className="h-4 w-4" />
                </Link>
              </Button>
              <Button asChild variant="outline" size="lg">
                <a href={`tel:${siteConfig.phone}`}>{siteConfig.phoneDisplay}</a>
              </Button>
            </div>
          </div>
          {heroPhoto && (
            <div className="relative hidden aspect-[4/3] overflow-hidden rounded-2xl border border-surface-border lg:block">
              <Image
                src={heroPhoto.src}
                alt={heroPhoto.alt}
                fill
                priority
                sizes="(min-width:1024px) 40vw, 100vw"
                className="object-cover"
              />
            </div>
          )}
        </div>
      </section>

      {isPetawawa && (
        <section className="container-max pt-10">
          <div className="flex items-start gap-3 rounded-2xl border border-sky-400/25 bg-sky-500/5 p-6">
            <Medal className="mt-0.5 h-5 w-5 shrink-0 text-sky-400" aria-hidden />
            <p className="text-sm sm:text-base leading-relaxed">
              <span className="font-semibold">
                Garrison Petawawa: your discount lives here.
              </span>{" "}
              PVS is veteran operated. Serving members, veterans, military
              families, and first responders save 10% on every service, from
              windows to snow (not combinable with other offers above 10%).
              Mention your service when you request a quote.
            </p>
          </div>
        </section>
      )}

      {snowLocal && (
        <section className="container-max pt-10">
          <div className="flex flex-col gap-4 rounded-2xl border border-sky-400/30 bg-gradient-to-r from-blue-950 via-blue-900 to-sky-900 p-6 sm:flex-row sm:items-center sm:justify-between sm:p-7">
            <div className="flex items-start gap-3">
              <Snowflake className="mt-0.5 h-5 w-5 shrink-0 text-sky-300" aria-hidden />
              <p className="text-sm sm:text-base leading-relaxed text-sky-50">
                <span className="font-semibold text-white">
                  {snowLocal.headline}.
                </span>{" "}
                {area.snowStatus === "expanding"
                  ? `Our snow routes now reach ${area.name} and spots are limited while the route grows. `
                  : "Routes are capped, so reserve before they fill. "}
                Tractors on every route, and you can track them live.
              </p>
            </div>
            <div className="flex shrink-0 flex-wrap gap-2">
              <Button asChild>
                <Link href="/winter-packages">
                  Snow plans
                  <ArrowRight className="h-4 w-4" />
                </Link>
              </Button>
              <Button asChild variant="outline">
                <Link href="/live-map">Live map</Link>
              </Button>
            </div>
          </div>
        </section>
      )}

      {area.localNotes && area.localNotes.length > 0 && (
        <section className="container-max pt-10 sm:pt-14">
          <div className="max-w-3xl space-y-5">
            {area.localNotes.map((p) => (
              <p
                key={p.slice(0, 40)}
                className="text-base sm:text-lg text-muted-foreground leading-relaxed"
              >
                {p}
              </p>
            ))}
          </div>
        </section>
      )}

      <section className="container-max py-14 sm:py-20">
        <SectionHeading
          eyebrow={`Why ${area.name} Picks PVS`}
          title={`Local Property Care in ${area.name}`}
          align="left"
        />
        <ul className="mt-8 grid gap-4 sm:grid-cols-3">
          {area.whyHere.map((reason) => (
            <li
              key={reason}
              className="surface-card p-5 flex gap-3 text-sm"
            >
              <Check
                className="h-5 w-5 text-primary shrink-0 mt-0.5"
                strokeWidth={3}
              />
              <span>{reason}</span>
            </li>
          ))}
        </ul>
      </section>

      <section className="container-max pb-14 sm:pb-20">
        <SectionHeading
          eyebrow="Top Services Here"
          title={`PVS Services in ${area.name}`}
          description={`A good place to start for ${area.name} homes.`}
          align="left"
        />
        <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {topServices.map((s) => (
            <Link
              key={s.slug}
              href={serviceInAreaHref(s.slug, area)}
              className="surface-card surface-card-hover p-6 flex flex-col gap-3 group"
            >
              <div className="grid h-10 w-10 place-items-center rounded-xl bg-primary/15 text-primary">
                <s.icon className="h-5 w-5" />
              </div>
              <h3 className="text-lg font-semibold leading-tight">
                {s.name} in {area.name}
              </h3>
              <p className="text-sm text-muted-foreground line-clamp-3">
                {s.shortDescription}
              </p>
              <div className="mt-auto pt-2 inline-flex items-center gap-1.5 text-sm font-medium text-primary">
                Learn more
                <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
              </div>
            </Link>
          ))}
        </div>
      </section>

      <section className="container-max pb-14 sm:pb-20">
        <SectionHeading
          eyebrow="Every Service, Locally"
          title={`All PVS Services in ${area.name}`}
          description={`Dedicated local pages for every service we run in ${area.name}.${isHomeTown(area) ? "" : ` ${HOME_TOWNS_NOTE}`}`}
          align="left"
        />
        <ul className="mt-6 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {coreServices.map((s) => (
            <li key={s.slug}>
              <Link
                href={`/services/${s.slug}/${area.slug}`}
                className="flex items-center gap-2 rounded-xl border border-surface-border bg-surface/60 px-4 py-3 text-sm hover:bg-surface transition-colors"
              >
                <MapPin className="h-3.5 w-3.5 shrink-0 text-primary" />
                {s.name} in {area.name}
              </Link>
            </li>
          ))}
        </ul>
      </section>

      {area.faqs && area.faqs.length > 0 && (
        <FaqSection
          items={area.faqs}
          eyebrow={`${area.name} FAQs`}
          title={`Questions ${area.name} Homeowners Ask`}
          description={`Straight answers about how PVS works in ${area.name}.`}
        />
      )}

      {area.neighbourhoods.length > 0 && (
        <section className="container-max pb-14 sm:pb-20">
          <SectionHeading
            eyebrow="Neighbourhoods We Serve"
            title={`${area.name} Neighbourhoods on Our Routes`}
            align="left"
          />
          <ul className="mt-6 flex flex-wrap gap-2">
            {area.neighbourhoods.map((n) => (
              <li
                key={n}
                className="rounded-full border border-surface-border bg-surface/60 px-4 py-2 text-sm"
              >
                {n}
              </li>
            ))}
          </ul>
        </section>
      )}

      <CtaBand />
    </>
  );
}
