import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Check, Phone } from "lucide-react";
import { generateMetadata, generateStaticParams } from "@/app/services/[slug]/page";
import { PhotoCta } from "@/components/photos";
import { Button, Section } from "@/components/ui2";
import { ClosingCall } from "@/components/v2/PageIntro";
import { ServicePhotos } from "@/components/v2/ServicePhotos";
import { SITE_PHOTOS, SitePhoto } from "@/components/v2/photos";
import { EquipmentByTown } from "@/components/winter/equipment-by-town";
import { LiveFleetMapSection } from "@/components/winter/live-fleet-map";
import { PortalStrip } from "@/components/winter/portal-showcase";
import { serviceFaqs } from "@/lib/content/faq";
import { getOffer } from "@/lib/content/offers";
import { areasListedForService, serviceInAreaHref } from "@/lib/content/service-areas";
import { getServiceCopy } from "@/lib/content/service-copy";
import { getService } from "@/lib/content/services";
import { getGalleryForService } from "@/lib/content/work-categories";
import { PHOTO_SERVICES } from "@/lib/photos/manifest";
import { BUSINESS_REF } from "@/lib/seo";
import { siteConfig } from "@/lib/site";
import { telHref } from "@/lib/v2/brand";
import { photoPlanFor, photosForPlan } from "@/lib/v2/service-photos";

/**
 * One service, new design. Shown at "/services/<service>" on a preview device.
 *
 * The list of pages, the title, the description, the canonical address and
 * Open Graph are the current page's own functions, and the search-engine
 * markup is the same (tests/v2-site.test.ts compares them). Every sentence
 * comes from the same content files the current page reads. The photos are the
 * photo system's cleared ones.
 *
 * Left out on purpose: the two window cleaning clips on the current page (see
 * docs/decisions/site.md).
 */
export { generateMetadata, generateStaticParams };

const quiet = "inline-flex min-h-12 items-center font-semibold text-pvs-sky underline underline-offset-4 hover:text-pvs-sky-soft";

export default async function V2ServicePage(props: { params: Promise<{ slug: string }> }) {
  const params = await props.params;
  const service = getService(params.slug);
  if (!service) notFound();

  const snow = service.division === "snowland";
  const copy = getServiceCopy(service.slug);
  const faqs = serviceFaqs[service.slug];
  const areas = areasListedForService(service.slug);
  const gallery = getGalleryForService(service.slug);
  const related = (service.pairsWith ?? []).map((slug) => getService(slug)).filter((s): s is NonNullable<typeof s> => Boolean(s));
  const snowOffer = snow ? getOffer("winter-reserve") : undefined;
  const quoteHref = `/quote?service=${service.slug}`;
  const plan = photoPlanFor(service.slug);
  const shown = plan ? photosForPlan(plan, SITE_PHOTOS[plan.hero]) : null;
  const photoLabel = plan ? PHOTO_SERVICES.find((s) => s.slug === plan.from)?.label ?? service.name : service.name;

  const jsonLd: object[] = [
    {
      "@context": "https://schema.org",
      "@type": "Service",
      "@id": `${siteConfig.url}/services/${service.slug}#service`,
      name: service.name,
      description: service.shortDescription,
      serviceType: service.name,
      // The business is declared once, in app/layout.tsx.
      provider: BUSINESS_REF,
      areaServed:
        service.division === "snowland"
          ? [
              { "@type": "City", name: "Petawawa" },
              { "@type": "City", name: "Pembroke" },
            ]
          : [
              { "@type": "City", name: "Petawawa" },
              { "@type": "City", name: "Pembroke" },
              { "@type": "AdministrativeArea", name: "Ottawa Valley" },
            ],
      offers: {
        "@type": "Offer",
        availability: "https://schema.org/InStock",
        priceCurrency: "CAD",
        url: `${siteConfig.url}/quote?service=${service.slug}`,
      },
    },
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
          name: "Services",
          item: `${siteConfig.url}/services`,
        },
        {
          "@type": "ListItem",
          position: 3,
          name: service.name,
          item: `${siteConfig.url}/services/${service.slug}`,
        },
      ],
    },
  ];

  if (faqs && faqs.length > 0) {
    jsonLd.push({
      "@context": "https://schema.org",
      "@type": "FAQPage",
      mainEntity: faqs.map((f) => ({
        "@type": "Question",
        name: f.q,
        acceptedAnswer: { "@type": "Answer", text: f.a },
      })),
    });
  }

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />

      <Section className="!pb-8 !pt-6">
        <Link href="/services" className={`${quiet} gap-2`}>
          <ArrowLeft aria-hidden className="h-4 w-4" />
          All services
        </Link>
        <div className="mt-2 grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:gap-12">
          <div className="min-w-0">
            <h1 className="text-[2rem] font-extrabold leading-tight tracking-tight text-pvs-text-strong sm:text-5xl">
              {snow ? `${service.name} in Pembroke & Petawawa` : `${service.name} in the Ottawa Valley`}
            </h1>
            <p className="mt-3 max-w-2xl text-lg text-pvs-text-body">{service.shortDescription}</p>
            <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
              <Button asChild variant="secondary" size="lg">
                <Link href={quoteHref}>Get a free quote</Link>
              </Button>
              <Button asChild variant="ghost" size="lg">
                <a href={telHref()}>
                  <Phone aria-hidden className="mr-2 h-5 w-5 shrink-0 text-pvs-sky" />
                  {siteConfig.phoneDisplay}
                </a>
              </Button>
            </div>
            <h2 className="mt-8 text-lg font-bold text-pvs-text-strong">What you get</h2>
            <ul className="mt-3 flex flex-col gap-2">
              {service.features.map((feature) => (
                <li key={feature} className="flex items-start gap-2 text-pvs-text-body">
                  <Check aria-hidden className="mt-1 h-4 w-4 shrink-0 text-pvs-grass" strokeWidth={3} />
                  {feature}
                </li>
              ))}
            </ul>
          </div>
          {plan ? <SitePhoto photo={plan.hero} shape="aspect-[4/3]" focus={plan.focus} eager sizes="(min-width: 1200px) 576px, (min-width: 1024px) 50vw, 100vw" /> : null}
        </div>
      </Section>

      {copy ? (
        <Section className="!py-6">
          <div className="flex max-w-3xl flex-col gap-4 text-lg text-pvs-text-body">
            {copy.intro.map((paragraph) => (
              <p key={paragraph.slice(0, 40)}>{paragraph}</p>
            ))}
          </div>
        </Section>
      ) : null}

      {plan && shown ? (
        <Section title={plan.own ? "From our own jobs" : `Photos from our ${photoLabel.toLowerCase()} jobs`} intro="Real PVS work across Petawawa, Pembroke, and the Ottawa Valley.">
          <ServicePhotos pairs={shown.pairs} photos={shown.photos} service={plan.from} serviceLabel={photoLabel} />
          <div className="mt-6 flex flex-wrap items-center gap-x-6 gap-y-3">
            {plan.own ? <PhotoCta service={plan.from} id={`service-${service.slug}`} from="photo" serviceLabel={service.name} /> : null}
            {gallery ? (
              <Link href={`/our-work/${gallery.slug}`} className={quiet}>
                View full gallery
              </Link>
            ) : null}
          </div>
        </Section>
      ) : null}

      {/* The current page's own snow parts, unchanged: the equipment, the live map and the portal. */}
      {snow ? (
        <>
          <EquipmentByTown id="snow-equipment" className="pb-2" description="Snow routes run in Pembroke and Petawawa, and the machine is set by town. Other Valley towns are not on snow routes yet." />
          <LiveFleetMapSection />
          <PortalStrip />
        </>
      ) : null}

      {snowOffer?.active ? (
        <Section title={snowOffer.headline} intro={snowOffer.body}>
          <Button asChild variant="secondary">
            <Link href={snowOffer.ctaHref}>{snowOffer.ctaLabel}</Link>
          </Button>
        </Section>
      ) : null}

      {copy ? (
        <Section title={`Why homeowners book our ${service.name.toLowerCase()}`}>
          <dl className="grid gap-x-12 gap-y-6 sm:grid-cols-2">
            {copy.benefits.map((benefit) => (
              <div key={benefit.title} className="border-t border-pvs-navy-700 pt-4">
                <dt className="text-lg font-bold text-pvs-text-strong">{benefit.title}</dt>
                <dd className="mt-1 text-pvs-text-muted">{benefit.body}</dd>
              </div>
            ))}
          </dl>
        </Section>
      ) : null}

      {copy ? (
        <Section title="From quote to done">
          <ol className="grid gap-x-10 gap-y-6 sm:grid-cols-2">
            {copy.process.map((step, i) => (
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
      ) : null}

      <Section className="!py-6">
        <p className="max-w-3xl border-l-4 border-pvs-sun pl-4 text-lg text-pvs-text-body">
          <strong className="text-pvs-text-strong">Military &amp; veteran discount.</strong> Serving members, veterans, and military families save 10% on {service.name.toLowerCase()}. Not combinable with other offers above 10%. Just mention your service when you request a quote.
        </p>
      </Section>

      {areas.length ? (
        <Section
          title={`${service.name} across the Ottawa Valley`}
          intro={
            snow
              ? "Snow routes run in Pembroke and Petawawa. Other Valley towns are not on snow routes yet."
              : `PVS books ${service.name.toLowerCase()} jobs in these Valley towns most often.`
          }
        >
          <ul className="flex flex-wrap gap-2">
            {areas.map((area) => (
              <li key={area.slug}>
                <Link
                  href={serviceInAreaHref(service.slug, area)}
                  className="pvs-press inline-flex min-h-12 items-center rounded-full border border-pvs-navy-600 px-5 font-semibold text-pvs-text-strong hover:bg-pvs-navy-800"
                >
                  {service.name} in {area.name}
                </Link>
              </li>
            ))}
          </ul>
        </Section>
      ) : null}

      {faqs?.length ? (
        <Section narrow title={`${service.name}, common questions`}>
          <div className="flex flex-col">
            {faqs.map((item) => (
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
      ) : null}

      {related.length ? (
        <Section title="Often booked together" intro="Services Petawawa and Pembroke customers often book alongside this one.">
          <ul className="divide-y divide-pvs-navy-700 border-y border-pvs-navy-700">
            {related.map((s) => (
              <li key={s.slug}>
                <Link href={`/services/${s.slug}`} className="pvs-press group flex min-h-16 flex-col justify-center py-3 hover:bg-pvs-navy-900">
                  <span className="font-bold text-pvs-text-strong underline-offset-4 group-hover:underline">{s.name}</span>
                  <span className="text-pvs-text-muted">{s.shortDescription}</span>
                </Link>
              </li>
            ))}
          </ul>
        </Section>
      ) : null}

      <ClosingCall />
    </>
  );
}
