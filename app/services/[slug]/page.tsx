import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ArrowRight, Check, MapPin, Medal, Minus, Phone, Plus } from "lucide-react";
import { services, getService } from "@/lib/content/services";
import { getServiceCopy } from "@/lib/content/service-copy";
import { getServiceDetails } from "@/lib/content/service-details";
import { TOUR_SCENES } from "@/lib/content/property-tour";
import { getPair, pairPhotos } from "@/lib/photos/manifest";
import {
  areasListedForService,
  serviceAreas,
  serviceInAreaHref,
} from "@/lib/content/service-areas";
import { getGalleryForService } from "@/lib/content/work-categories";
import { servicePhotos, type ServicePhoto } from "@/lib/content/service-photos";
import { serviceFaqs } from "@/lib/content/faq";
import { Button } from "@/components/ui/button";
import { ServiceScene } from "@/components/property-tour/service-scene";
import { CtaBand } from "@/components/cta-band";
import {
  ServiceAmbience,
  ambienceForService,
} from "@/components/service-ambience";
import { BeforeAfterSlider } from "@/components/ui/before-after-slider";
import { EquipmentByTown } from "@/components/winter/equipment-by-town";
import { LiveFleetMapSection } from "@/components/winter/live-fleet-map";
import { PortalStrip } from "@/components/winter/portal-showcase";
import { siteConfig } from "@/lib/site";
import { BUSINESS_REF, openGraphFor } from "@/lib/seo";

type Params = { slug: string };

const SECTION = "container-max scroll-mt-24 pt-16 sm:pt-24";

/** A better first photo than the gallery's own first one. */
const HERO: Record<string, { src: string; alt: string }> = {
  "junk-removal": {
    src: "/images/gallery/junk-removal/junk-job-04.jpg",
    alt: "PVS trailer loaded with junk and debris ready for disposal",
  },
};

/** Where the full name reads badly inside a sentence. */
const QUOTE_NAME: Record<string, string> = {
  "house-washing": "house washing",
  "hedge-trimming": "hedge trimming",
  "landscaping-services": "landscaping",
  "spring-cleanup": "spring cleanup",
  "fall-cleanup": "fall cleanup",
  "property-cleanouts": "cleanout",
  "property-touch-ups": "touch-up",
  "snow-removal": "snow removal",
  "seasonal-snow-contract": "seasonal snow",
  "walkway-clearing": "walkway clearing",
};

/** True before and after pairs of the same spot (lib/photos/manifest.ts). */
const PAIR: Record<string, string> = {
  "gutter-cleaning": "gutter-run-garden",
  "window-cleaning": "skylight-clean",
};

// The clips live on Cloudinary (scripts/upload-video.js) so the repo stays small.
const WINDOW_VIDEOS = [
  {
    src: "https://res.cloudinary.com/dd0eudc0t/video/upload/q_auto,f_auto/v1781847470/pvs/videos/windows/ijdnxk5airkxznwg2qvq.mp4",
    caption: "Up-close glass detail",
  },
  {
    src: "https://res.cloudinary.com/dd0eudc0t/video/upload/q_auto,f_auto/v1781847687/pvs/videos/windows/iqu8vgtpplo6ydrp0c89.mp4",
    caption: "Storefront pass, start to finish",
  },
];

export function generateStaticParams() {
  return services.map((s) => ({ slug: s.slug }));
}

export async function generateMetadata(
  props: {
    params: Promise<Params>;
  }
): Promise<Metadata> {
  const params = await props.params;
  const service = getService(params.slug);
  if (!service) return {};
  const title =
    service.division === "snowland"
      ? `${service.name} in Pembroke & Petawawa`
      : `${service.name} in Petawawa, Pembroke & Ottawa Valley`;
  const description =
    service.division === "snowland"
      ? `${service.shortDescription} Tractors on every route in Pembroke and Petawawa. Free custom quote within one business day.`
      : `${service.shortDescription} Trusted by Petawawa & Pembroke homeowners, free quote within one business day.`;
  return {
    title,
    description,
    alternates: { canonical: `/services/${service.slug}` },
    openGraph: openGraphFor({
      path: `/services/${service.slug}`,
      title: `${service.name} · ${siteConfig.shortName}`,
      description,
    }),
  };
}

export default async function ServiceDetailPage(
  props: {
    params: Promise<Params>;
  }
) {
  const params = await props.params;
  const service = getService(params.slug);
  if (!service) notFound();

  const copy = getServiceCopy(service.slug);
  const related = (service.pairsWith ?? [])
    .map((slug) => getService(slug))
    .filter((s): s is NonNullable<typeof s> => Boolean(s));

  // Towns to list for THIS service. Each one links to its service + town
  // page, which gives Google a strong "service in city" cross-link signal.
  // Snow services list every town where snow is offered, see
  // areasListedForService.
  // A service no town features yet still says where it is offered: the two home towns.
  const featuredIn = areasListedForService(service.slug);
  const relevantAreas = featuredIn.length > 0 ? featuredIn : serviceAreas.filter((a) => a.slug === "petawawa" || a.slug === "pembroke");

  // Photos for the inline strip + "View full gallery" CTA. Resolves the
  // service's own gallery first, then falls back to a related category so
  // every service page has at least one real PVS photo on it.
  const gallery = getGalleryForService(service.slug);

  const faqs = serviceFaqs[service.slug];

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

  const details = getServiceDetails(service.slug)!;
  const snow = service.division === "snowland";
  const quoteHref = `/quote?service=${service.slug}`;
  const quoteName = QUOTE_NAME[service.slug] ?? service.name.toLowerCase();

  // Photos. A gallery only counts as this service's own when it is not
  // borrowed from a neighbour (see SERVICE_GALLERY_ALIAS). Services without
  // photos of their own get the drawn property instead, and never show
  // someone else's job as theirs.
  const ownGallery = gallery && (gallery.slug === service.slug || service.slug === "landscaping-services") ? gallery : undefined;
  const chosen = servicePhotos[service.slug];
  const hero = chosen?.hero ?? HERO[service.slug] ?? ownGallery?.photos[0];
  const scene = TOUR_SCENES.find((s) => s.services.includes(service.slug));
  const pair = PAIR[service.slug] ? getPair(PAIR[service.slug]) : undefined;
  const pairShots = pair ? pairPhotos(pair) : undefined;
  const shown = new Set([hero?.src, pairShots?.before.src, pairShots?.after.src]);
  const workPhotos: ServicePhoto[] =
    chosen?.photos ??
    (ownGallery?.photos ?? [])
      .filter((p) => !shown.has(p.src))
      .slice(0, 3)
      .map(({ src, alt }) => ({ src, alt }));
  const showBeforeAfter = service.slug === "house-washing";
  const showVideoReel = service.slug === "window-cleaning";
  const hasPhotos = workPhotos.length > 0;

  const ambience = ambienceForService(service.slug);

  const jumps = [
    { href: "#included", label: "What's included" },
    ...(hasPhotos ? [{ href: "#photos", label: "Photos" }] : []),
    { href: "#how", label: "How it works" },
    { href: "#price", label: "Price and timing" },
    { href: "#questions", label: "Questions" },
  ];

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />

      {ambience && <ServiceAmbience theme={ambience} />}

      {/* 1. What it is, what it looks like, what to do next. */}
      <section className="container-max relative pt-8 sm:pt-12">
        <Link
          href="/services"
          className="-ml-1 inline-flex min-h-11 items-center gap-1.5 px-1 text-sm text-muted-foreground transition-colors hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden />
          All services
        </Link>

        <div className="mt-3 grid items-center gap-8 lg:grid-cols-2 lg:gap-12">
          <div className="min-w-0">
            <h1 className="heading-section text-balance">
              {snow
                ? `${service.name} in Pembroke & Petawawa`
                : `${service.name} in the Ottawa Valley`}
            </h1>
            <p className="mt-4 max-w-xl text-base leading-relaxed text-muted-foreground sm:text-lg">
              {service.shortDescription}
            </p>
            <div className="mt-7 flex flex-col gap-3 sm:flex-row">
              <Button asChild size="lg">
                <Link href={quoteHref}>
                  Get my free quote
                  <ArrowRight className="h-4 w-4" aria-hidden />
                </Link>
              </Button>
              <Button asChild variant="outline" size="lg">
                <a href={`tel:${siteConfig.phone}`}>
                  <Phone className="h-4 w-4" aria-hidden />
                  {siteConfig.phoneDisplay}
                </a>
              </Button>
            </div>
            <dl className="mt-8 grid gap-x-8 gap-y-4 border-t border-surface-border pt-5 sm:grid-cols-2">
              <div>
                <dt className="text-sm text-muted-foreground">Best time to book</dt>
                <dd className="mt-0.5 font-semibold">{details.bestTime}</dd>
              </div>
              <div>
                <dt className="text-sm text-muted-foreground">Your quote</dt>
                <dd className="mt-0.5 font-semibold">Free, within one business day</dd>
              </div>
            </dl>
          </div>

          {hero ? (
            <div className="relative aspect-[4/3] overflow-hidden rounded-2xl border border-surface-border">
              <Image
                src={hero.src}
                alt={hero.alt}
                fill
                priority
                sizes="(min-width:1200px) 560px, (min-width:1024px) 50vw, 100vw"
                className="object-cover"
              />
            </div>
          ) : scene ? (
            <ServiceScene id={scene.id} className="aspect-[4/3] rounded-2xl border border-surface-border" />
          ) : null}
        </div>
        <div id="sticky-cta-sentinel" aria-hidden className="h-px w-px" />

        <nav aria-label="On this page" className="mt-8 border-y border-surface-border">
          <ul className="flex flex-wrap gap-x-6">
            {jumps.map((j) => (
              <li key={j.href}>
                <a
                  href={j.href}
                  className="inline-flex min-h-12 items-center text-sm font-medium text-muted-foreground underline-offset-4 transition-colors hover:text-foreground hover:underline"
                >
                  {j.label}
                </a>
              </li>
            ))}
          </ul>
        </nav>
      </section>

      {/* 2. The problem, and whether this is for you. */}
      <section className={SECTION}>
        <h2 className="heading-section max-w-3xl text-balance">{details.problem}</h2>
        <div className="mt-8 grid gap-10 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] lg:gap-16">
          <div className="space-y-5">
            {copy?.intro.map((p) => (
              <p key={p.slice(0, 40)} className="text-base leading-relaxed text-muted-foreground sm:text-lg">
                {p}
              </p>
            ))}
          </div>
          <div className="self-start border-l-2 border-amber-400 pl-6">
            <h3 className="text-lg font-semibold">A good fit if</h3>
            <ul className="mt-4 space-y-4 leading-relaxed">
              {details.fit.map((f) => (
                <li key={f}>{f}</li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      {/* 3. Exactly what is and is not part of it. */}
      <section id="included" className={SECTION}>
        <h2 className="heading-section text-balance">What&apos;s included, and what&apos;s not</h2>
        <div className="mt-8 grid gap-10 md:grid-cols-2 md:gap-16">
          <div>
            <h3 className="text-lg font-semibold">Included</h3>
            <ul className="mt-3 divide-y divide-surface-border border-y border-surface-border">
              {service.features.map((f) => (
                <li key={f} className="flex gap-3 py-3.5">
                  <Check className="mt-0.5 h-5 w-5 shrink-0 text-emerald-400" strokeWidth={3} aria-hidden />
                  <span>{f}</span>
                </li>
              ))}
            </ul>
          </div>
          <div>
            <h3 className="text-lg font-semibold">Not included</h3>
            <ul className="mt-3 divide-y divide-surface-border border-y border-surface-border">
              {details.notIncluded.map((f) => (
                <li key={f} className="flex gap-3 py-3.5 text-muted-foreground">
                  <Minus className="mt-0.5 h-5 w-5 shrink-0" aria-hidden />
                  <span>{f}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      {/* 4. Proof. Only this service's own jobs. */}
      {hasPhotos && (
        <section id="photos" className={SECTION}>
          <h2 className="heading-section text-balance">From our own jobs</h2>
          {showBeforeAfter && (
            <div className="mt-8">
              <BeforeAfterSlider
                beforeSrc="/images/beforeafter/window-before.jpg"
                afterSrc="/images/beforeafter/window-after.jpg"
                beforeAlt="A window and the siding around it before a wash, grey film on the boards"
                afterAlt="The same window and siding after the wash"
                beforeCrop={{ x: 0.19, y: 0.205, w: 0.64, h: 0.64 }}
                aspectClass="aspect-[4/3]"
                className="max-w-3xl"
              />
              <p className="mt-3 text-sm text-muted-foreground">
                Drag the slider. One window and the siding around it, before and after a wash.
              </p>
            </div>
          )}
          {pair && pairShots && (
            <figure className="mt-8">
              <div className="grid gap-4 sm:grid-cols-2">
                {([["Before", pairShots.before], ["After", pairShots.after]] as const).map(([label, p]) => (
                  <div key={label} className="relative aspect-[4/3] overflow-hidden rounded-2xl border border-surface-border">
                    <Image src={p.src} alt={p.alt} fill sizes="(min-width:640px) 50vw, 100vw" className="object-cover" />
                    <span className="absolute left-3 top-3 rounded-md bg-[#0A0E17]/85 px-3 py-1 text-sm font-semibold text-white">
                      {label}
                    </span>
                  </div>
                ))}
              </div>
              <figcaption className="mt-3 text-sm text-muted-foreground">{pair.caption}</figcaption>
            </figure>
          )}
          {showVideoReel && (
            <div className="mt-8 grid max-w-2xl grid-cols-2 gap-4">
              {WINDOW_VIDEOS.map((v) => (
                <figure key={v.src}>
                  <video
                    src={v.src}
                    controls
                    muted
                    playsInline
                    preload="none"
                    poster={v.src.replace("/upload/q_auto,f_auto/", "/upload/so_1,w_600,q_auto/").replace(/\.mp4$/, ".jpg")}
                    aria-label={v.caption}
                    className="aspect-[9/16] w-full rounded-2xl border border-surface-border bg-surface/50 object-cover"
                  />
                  <figcaption className="mt-2 text-sm text-muted-foreground">{v.caption}</figcaption>
                </figure>
              ))}
            </div>
          )}
          {chosen?.lead && (
            <div className="relative mt-8 aspect-[4/3] overflow-hidden rounded-2xl border border-surface-border sm:aspect-[2/1]">
              <Image src={chosen.lead.src} alt={chosen.lead.alt} fill sizes="(min-width:1200px) 1136px, 100vw" className="object-cover object-top" />
            </div>
          )}
          <div className={`mt-4 grid gap-x-4 gap-y-6 sm:grid-cols-2 ${chosen?.lead ? "" : "sm:mt-8"} ${workPhotos.length % 3 === 0 ? "lg:grid-cols-3" : ""}`}>
            {workPhotos.map((p, i) => (
              <figure key={p.src} className={workPhotos.length === 3 && i === 2 ? "sm:hidden lg:block" : ""}>
                <div className="relative aspect-[4/3] overflow-hidden rounded-2xl border border-surface-border bg-surface/50">
                  <Image
                    src={p.src}
                    alt={p.alt}
                    fill
                    sizes={workPhotos.length % 3 === 0 ? "(min-width:1024px) 33vw, (min-width:640px) 50vw, 100vw" : "(min-width:1200px) 560px, (min-width:640px) 50vw, 100vw"}
                    className="object-cover"
                  />
                </div>
                {p.caption && <figcaption className="mt-2 text-sm text-muted-foreground">{p.caption}</figcaption>}
              </figure>
            ))}
          </div>
          {ownGallery && (
            <Button asChild variant="outline" className="mt-6">
              <Link href={`/our-work/${ownGallery.slug}`}>
                See the full gallery
                <ArrowRight className="h-4 w-4" aria-hidden />
              </Link>
            </Button>
          )}
        </section>
      )}

      {/* 5. What happens after you ask. */}
      {copy && (
        <section id="how" className={SECTION}>
          <h2 className="heading-section text-balance">How it works</h2>
          <ol className="mt-8 grid gap-x-10 gap-y-8 sm:grid-cols-2 lg:grid-cols-4">
            {copy.process.map((step, i) => (
              <li key={step.title} className="border-t-2 border-primary pt-4">
                <span aria-hidden className="font-display text-3xl font-bold text-amber-300">
                  {i + 1}
                </span>
                <h3 className="mt-1 text-lg font-semibold leading-snug">{step.title}</h3>
                <p className="mt-2 leading-relaxed text-muted-foreground">{step.body}</p>
              </li>
            ))}
          </ol>
        </section>
      )}

      {/* 6. Price and timing, then the next step. */}
      <section id="price" className={SECTION}>
        <div className="grid gap-10 rounded-2xl border border-surface-border bg-surface/60 p-6 sm:p-10 md:grid-cols-2 md:gap-16">
          <div>
            <h2 className="font-display text-3xl font-bold leading-tight">What affects the price</h2>
            <ul className="mt-5 list-disc space-y-3 pl-5 leading-relaxed marker:text-amber-300">
              {details.priceFactors.map((f) => (
                <li key={f}>{f}</li>
              ))}
            </ul>
          </div>
          <div>
            <h2 className="font-display text-3xl font-bold leading-tight">Best time to book</h2>
            <p className="mt-5 leading-relaxed text-muted-foreground">{details.timing}</p>
            <div className="mt-7 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
              <Button asChild size="lg">
                <Link href={quoteHref}>Get my free quote</Link>
              </Button>
              {snow && (
                <Button asChild variant="outline" size="lg">
                  <Link href="/winter-packages#packages">Compare snow packages</Link>
                </Button>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Snow only: the machines, the live map and the portal. */}
      {snow && (
        <>
          <EquipmentByTown
            id="snow-equipment"
            className="pb-2"
            description="Snow routes run in Pembroke and Petawawa, and the machine is set by town. Other Valley towns are not on snow routes yet."
          />
          <LiveFleetMapSection />
          <PortalStrip />
        </>
      )}

      {/* 7. Why us, with the discount and its terms. */}
      <section className={SECTION}>
        <h2 className="heading-section text-balance">Why your neighbours call PVS</h2>
        <p className="mt-4 max-w-2xl text-base leading-relaxed text-muted-foreground sm:text-lg">
          Veteran-owned, insured and based in Petawawa, with our own local crews.
        </p>
        {copy && (
          <dl className="mt-8 grid gap-x-16 gap-y-7 sm:grid-cols-2">
            {copy.benefits.map((b) => (
              <div key={b.title}>
                <dt className="text-lg font-semibold">{b.title}</dt>
                <dd className="mt-1.5 leading-relaxed text-muted-foreground">{b.body}</dd>
              </div>
            ))}
          </dl>
        )}
        <div className="mt-10 flex gap-4 border-l-2 border-sky-400 pl-6">
          <Medal className="mt-1 h-5 w-5 shrink-0 text-sky-400" aria-hidden />
          <p className="max-w-3xl leading-relaxed">
            <strong className="font-semibold">10% off for those who serve.</strong>{" "}
            Serving members, veterans, military families, and first responders
            get 10% off every service. It can&apos;t be combined with other
            offers above 10%, and we always apply whichever discount saves you
            more. Just mention your service when you request a quote.
          </p>
        </div>
      </section>

      {/* 8. Last questions. Plain <details>, so every answer is in the page. */}
      {faqs && faqs.length > 0 && (
        <section id="questions" className={SECTION}>
          <div className="grid gap-8 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] lg:gap-16">
            <div>
              <h2 className="heading-section text-balance">Common questions</h2>
              <p className="mt-4 leading-relaxed text-muted-foreground">
                Something else on your mind? Call or text{" "}
                <a href={`tel:${siteConfig.phone}`} className="whitespace-nowrap font-semibold text-foreground underline underline-offset-4">
                  {siteConfig.phoneDisplay}
                </a>
                .
              </p>
            </div>
            <div className="border-t border-surface-border">
              {faqs.map((f) => (
                <details key={f.q} className="group border-b border-surface-border">
                  <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-4 py-4 font-semibold [&::-webkit-details-marker]:hidden">
                    {f.q}
                    <Plus className="h-5 w-5 shrink-0 text-amber-300 transition-transform group-open:rotate-45 motion-reduce:transition-none" aria-hidden />
                  </summary>
                  <p className="pb-5 pr-9 leading-relaxed text-muted-foreground">{f.a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* 9. Where we do it, and what goes with it. */}
      {relevantAreas.length > 0 && (
        <section className={SECTION}>
          <h2 className="font-display text-3xl font-bold leading-tight">Where we do it</h2>
          {snow && (
            <p className="mt-3 text-muted-foreground">
              Snow routes run in Pembroke and Petawawa. Other Valley towns are not on snow routes yet.
            </p>
          )}
          <ul className="mt-5 flex flex-wrap gap-2">
            {relevantAreas.map((a) => (
              <li key={a.slug}>
                <Link
                  href={serviceInAreaHref(service.slug, a)}
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-surface-border bg-surface/60 px-4 text-sm transition-colors hover:bg-surface"
                >
                  <MapPin className="h-3.5 w-3.5 text-primary" aria-hidden />
                  {service.name} in {a.name}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {related.length > 0 && (
        <section className={SECTION}>
          <h2 className="font-display text-3xl font-bold leading-tight">Often booked together</h2>
          <ul className="mt-5 grid border-t border-surface-border md:grid-cols-3 md:gap-x-10 md:border-t-0">
            {related.map((s) => (
              <li key={s.slug} className="border-b border-surface-border md:border-b-0 md:border-t">
                <Link href={`/services/${s.slug}`} className="group flex h-full items-start gap-4 py-5">
                  <s.icon className="mt-0.5 h-5 w-5 shrink-0 text-primary" aria-hidden />
                  <span className="min-w-0">
                    <span className="block font-semibold underline-offset-4 group-hover:underline">{s.name}</span>
                    <span className="mt-1 block text-sm leading-relaxed text-muted-foreground">{s.shortDescription}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <CtaBand
        title={`Ready for a ${quoteName} quote?`}
        description="Send us a few details and we'll get back to you within one business day."
        primaryLabel="Get my free quote"
        primaryHref={quoteHref}
        seasonalLine={false}
      />
    </>
  );
}
