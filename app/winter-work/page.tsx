import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import {
  ArrowRight,
  CalendarCheck,
  Camera,
  Car,
  Check,
  FileCheck2,
  Gift,
  Hammer,
  HeartHandshake,
  Home,
  KeyRound,
  MapPin,
  Medal,
  Phone,
  Radio,
  ShieldCheck,
  Snowflake,
  Truck,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { FaqSection } from "@/components/faq-section";
import { QuoteCtaCard } from "@/components/home/quote-cta-card";
import { WinterCustomJobBand } from "@/components/winter/winter-work";
import {
  customWinterJob,
  winterServiceJobs,
  winterWorkFaqs,
  winterWorkPhotos,
  type WinterJob,
} from "@/lib/content/winter-work";
import { siteConfig } from "@/lib/site";
import { cn, formatPhone } from "@/lib/utils";

export const metadata: Metadata = {
  title:
    "Junk Removal, Cleanouts & Winter Property Work in Petawawa & Pembroke",
  description:
    "Junk removal, property cleanouts and winter property work in Petawawa and Pembroke. Insured, veteran-operated crew. Free quote in one business day.",
  alternates: { canonical: "/winter-work" },
  openGraph: {
    title:
      "Junk Removal, Cleanouts & Winter Work | Prestige View Services",
    description:
      "Between storms, our crew takes on junk removal, property cleanouts and real jobs of any size that fit. Petawawa, Pembroke and the Ottawa Valley.",
    url: "/winter-work",
    type: "website",
  },
};

/**
 * Winter Work hub. Snow is the main winter product; this page sells the
 * capacity between storms: junk removal, cleanouts, touch-ups, walkways,
 * and any other job that needs a crew, a truck and a trailer. Job data and
 * FAQs live in lib/content/winter-work.ts. The FAQPage JSON-LD is emitted
 * by <FaqSection />.
 */

const TRUST = [
  {
    icon: ShieldCheck,
    label: "Fully insured, $2M liability",
    href: "/insurance",
  },
  { icon: Medal, label: "Locally owned, veteran operated" },
  { icon: CalendarCheck, label: "Free quote in one business day" },
  { icon: MapPin, label: "Petawawa, Pembroke and the Valley" },
];

const STEPS = [
  {
    icon: Camera,
    title: "Send photos and a short description",
    body: "Snap what needs to go, or what needs doing, and add a line about access: stairs, a tight driveway, a locked garage.",
  },
  {
    icon: FileCheck2,
    title: "Get a firm quote within one business day",
    body: "Free, with no obligation. You know the price before a day is booked.",
  },
  {
    icon: Truck,
    title: "The crew shows up and does the work",
    body: "We arrive with truck and trailer, load everything, strap it down and haul it away.",
  },
];

const REASONS = [
  {
    icon: Car,
    title: "Get the car back in the garage",
    body: "Clear the garage now and the car spends the deep freeze inside. No scraping, no brushing off at 6 a.m.",
  },
  {
    icon: Home,
    title: "Basements and storage rooms",
    body: "Winter is when you are indoors looking at it. Point at what goes and we do the carrying.",
  },
  {
    icon: HeartHandshake,
    title: "Estate cleanouts",
    body: "Clearing a family home is hard enough. We handle the lifting and the hauling, set donations aside, and most are done in a day.",
  },
  {
    icon: KeyRound,
    title: "Move-outs",
    body: "Moving out, or turning a rental over? We clear what is left behind so the place is empty for whoever is next.",
  },
  {
    icon: Hammer,
    title: "Renovation debris",
    body: "Indoor renovations pile up fast in winter. We haul the tear-out so the work can keep moving.",
  },
  {
    icon: Gift,
    title: "Space back after the holidays",
    body: "The old couch the new one replaced. The appliance that finally quit. One pickup and it is gone.",
  },
];

const TEXT_LINK =
  "rounded-sm font-semibold text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background";

export default function WinterWorkPage() {
  const phoneHref = `tel:${formatPhone(siteConfig.phone)}`;
  const menu = [...winterServiceJobs, customWinterJob];

  return (
    <>
      {/* ---- Hero ---- */}
      <section className="relative overflow-hidden border-b border-surface-border">
        <div className="container-max grid gap-10 pb-14 pt-14 sm:pt-20 lg:grid-cols-12 lg:items-center">
          <div className="lg:col-span-7">
            <p className="eyebrow text-amber-300">
              <Truck className="h-3.5 w-3.5" aria-hidden />
              Winter work, between the storms
            </p>
            <h1 className="mt-3 font-display text-4xl font-bold tracking-tight text-balance sm:text-5xl">
              Junk removal, cleanouts and real jobs.{" "}
              <span className="text-gradient-season">All winter long.</span>
            </h1>
            <p className="mt-4 max-w-xl text-lg text-muted-foreground">
              Between storms, our crew, truck and trailer go to work for you.
              Junk hauled away. Garages, basements and estates cleared out.
              Real jobs of any size that fit, across Petawawa, Pembroke and
              the Ottawa Valley.
            </p>
            <div className="mt-7 flex flex-wrap gap-3">
              <Button asChild size="lg">
                <Link href="/quote">
                  Get a free quote
                  <ArrowRight className="h-4 w-4" aria-hidden />
                </Link>
              </Button>
              <Button asChild size="lg" variant="outline">
                <a href={phoneHref}>
                  <Phone className="h-4 w-4" aria-hidden />
                  Call {siteConfig.phoneDisplay}
                </a>
              </Button>
            </div>
            <ul className="mt-7 flex flex-wrap gap-2">
              {TRUST.map((t) => {
                const chip =
                  "inline-flex items-center gap-2 rounded-full border border-surface-border bg-surface/60 px-3.5 py-2 text-xs font-medium sm:text-sm";
                return (
                  <li key={t.label}>
                    {t.href ? (
                      <Link
                        href={t.href}
                        className={cn(
                          chip,
                          "transition-colors hover:border-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        )}
                      >
                        <t.icon
                          className="h-4 w-4 shrink-0 text-primary"
                          aria-hidden
                        />
                        {t.label}
                      </Link>
                    ) : (
                      <span className={chip}>
                        <t.icon
                          className="h-4 w-4 shrink-0 text-primary"
                          aria-hidden
                        />
                        {t.label}
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>

          {/* Job menu. Desktop only: on phones the jobs start right below. */}
          <nav
            aria-label="Winter work on this page"
            className="surface-card hidden p-3 lg:col-span-5 lg:block"
          >
            <p className="eyebrow px-3 pb-2 pt-3 text-muted-foreground">
              What we take on this winter
            </p>
            <ul>
              {menu.map((job) => {
                const custom = job.key === "custom-job";
                return (
                  <li key={job.key}>
                    <a
                      href={`#${job.key}`}
                      className="group flex items-center gap-3 rounded-xl px-3 py-3 transition-colors hover:bg-white/[0.05] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <span
                        className={cn(
                          "grid h-10 w-10 shrink-0 place-items-center rounded-xl",
                          custom
                            ? "bg-amber-400/15 text-amber-300"
                            : "bg-primary/15 text-primary"
                        )}
                      >
                        <job.icon className="h-5 w-5" aria-hidden />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-semibold">
                          {job.name}
                        </span>
                        <span className="block text-xs text-muted-foreground">
                          {job.label}
                        </span>
                      </span>
                      <ArrowRight
                        className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5"
                        aria-hidden
                      />
                    </a>
                  </li>
                );
              })}
            </ul>
          </nav>
        </div>
      </section>

      {/* ---- The jobs ---- */}
      <section className="container-max py-16 sm:py-20">
        <div className="max-w-2xl">
          <p className="eyebrow text-primary">What we take on</p>
          <h2 className="heading-section mt-2 text-balance">
            Real work for a real crew.
          </h2>
          <p className="mt-4 text-base leading-relaxed text-muted-foreground sm:text-lg">
            Every job is quoted up front and done by the same insured crew
            that runs our snow routes. Already on a snow plan with us? Mention
            it in the quote form and the job goes on the same account.
          </p>
        </div>

        <div className="mt-12 space-y-14 lg:space-y-20">
          {winterServiceJobs.map((job, index) => (
            <JobRow key={job.key} job={job} flip={index % 2 === 1} />
          ))}
        </div>

        <WinterCustomJobBand
          id={customWinterJob.key}
          hubLink={false}
          className="mt-14 lg:mt-20"
        />
      </section>

      {/* ---- How it works ---- */}
      <section className="border-y border-surface-border bg-surface/40">
        <div className="container-max py-16">
          <div className="max-w-2xl">
            <p className="eyebrow text-primary">How it works</p>
            <h2 className="heading-section mt-2 text-balance">
              Three steps. You do the first one.
            </h2>
          </div>
          <ol className="mt-9 grid gap-5 md:grid-cols-3">
            {STEPS.map((step, i) => (
              <li key={step.title} className="surface-card p-6">
                <div className="flex items-center gap-3">
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-primary/15 text-sm font-bold text-primary">
                    {i + 1}
                  </span>
                  <step.icon className="h-5 w-5 text-primary" aria-hidden />
                </div>
                <h3 className="mt-4 text-base font-semibold">{step.title}</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
                  {step.body}
                </p>
              </li>
            ))}
          </ol>
          <div className="mt-8">
            <Button asChild size="lg">
              <Link href="/quote">
                Start my quote
                <ArrowRight className="h-4 w-4" aria-hidden />
              </Link>
            </Button>
          </div>
        </div>
      </section>

      {/* ---- Real photos ---- */}
      <section className="container-max py-16 sm:py-20">
        <div className="max-w-2xl">
          <p className="eyebrow text-primary">From real jobs</p>
          <h2 className="heading-section mt-2 text-balance">
            Real jobs, real loads.
          </h2>
          <p className="mt-4 text-base leading-relaxed text-muted-foreground">
            No stock photos. Every photo here is our crew, our truck and our
            trailer on a real job.
          </p>
        </div>
        {/* The tall boxes set the row height; the wide one stretches to it. */}
        <ul className="mt-9 grid grid-cols-2 gap-3 sm:grid-cols-4 sm:gap-4">
          {winterWorkPhotos.map((photo) => {
            const wide = photo.shape === "wide";
            return (
              <li
                key={photo.src}
                className={cn(
                  "relative overflow-hidden rounded-2xl border border-surface-border",
                  wide
                    ? "col-span-2 aspect-[16/10] sm:aspect-auto"
                    : "aspect-[3/5]"
                )}
              >
                <Image
                  src={photo.src}
                  alt={photo.alt}
                  fill
                  loading="lazy"
                  sizes={
                    wide
                      ? "(max-width: 640px) 100vw, 50vw"
                      : "(max-width: 640px) 50vw, 25vw"
                  }
                  className="object-cover"
                  style={{ objectPosition: photo.focus }}
                />
              </li>
            );
          })}
        </ul>
      </section>

      {/* ---- Good reasons to call in winter ---- */}
      <section className="border-y border-surface-border bg-surface/40">
        <div className="container-max py-16">
          <div className="max-w-2xl">
            <p className="eyebrow text-primary">Who this is for</p>
            <h2 className="heading-section mt-2 text-balance">
              Good reasons to call in winter.
            </h2>
            <p className="mt-4 text-base leading-relaxed text-muted-foreground">
              The garage, the basement, the storage room: winter is when they
              finally get dealt with, and it is when our schedule has the most
              room.
            </p>
          </div>
          <ul className="mt-9 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {REASONS.map((reason) => (
              <li key={reason.title} className="surface-card p-6">
                <span className="grid h-11 w-11 place-items-center rounded-xl bg-primary/15 text-primary">
                  <reason.icon className="h-5 w-5" aria-hidden />
                </span>
                <h3 className="mt-4 text-base font-semibold">
                  {reason.title}
                </h3>
                <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
                  {reason.body}
                </p>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* ---- FAQ (also emits FAQPage JSON-LD) ---- */}
      <FaqSection
        items={winterWorkFaqs}
        eyebrow="Winter work FAQs"
        title="Straight answers before you book"
        description="What we take, how fast we can come, and what happens when a storm lands on your day."
      />

      {/* ---- Cross-sell: snow ---- */}
      <section className="container-max pb-4">
        <div className="relative overflow-hidden rounded-3xl border border-sky-400/25 bg-gradient-to-br from-blue-950 via-blue-900 to-sky-950 p-8 sm:p-11">
          <div
            aria-hidden
            className="pointer-events-none absolute -right-20 -top-20 h-72 w-72 rounded-full bg-sky-500/15 blur-3xl"
          />
          <div className="relative grid gap-8 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] lg:items-center">
            <div>
              <p className="eyebrow text-sky-300">
                <Snowflake className="h-3.5 w-3.5" aria-hidden />
                Seasonal snow removal
              </p>
              <h2 className="heading-section mt-3 text-balance text-white">
                Still shovelling?
              </h2>
              <p className="mt-3 max-w-xl text-base leading-relaxed text-sky-100/85">
                One seasonal plan covers the whole winter in Petawawa and
                Pembroke. Storms trigger us automatically, every driveway on
                our routes is cleared by tractor, and you can watch the
                tractors work on the live map.
              </p>
            </div>
            <div className="flex flex-col gap-3 sm:flex-row lg:flex-col">
              <Button asChild size="lg" variant="snowland">
                <Link href="/winter-packages">
                  Seasonal snow removal
                  <ArrowRight className="h-4 w-4" aria-hidden />
                </Link>
              </Button>
              <Button
                asChild
                size="lg"
                variant="outline"
                className="border-white/25 text-white hover:border-white/40 hover:bg-white/10"
              >
                <Link href="/live-map">
                  <Radio className="h-4 w-4" aria-hidden />
                  Live Tractor Map
                </Link>
              </Button>
            </div>
          </div>
        </div>
      </section>

      {/* ---- Final CTA ---- */}
      <section className="container-max grid gap-10 py-16 sm:py-20 lg:grid-cols-12 lg:items-center">
        <div className="lg:col-span-7">
          <p className="eyebrow text-amber-300">Ready when you are</p>
          <p className="heading-section mt-3 text-balance">
            Send the photos. We will take it from there.
          </p>
          <p className="mt-4 max-w-xl text-base leading-relaxed text-muted-foreground sm:text-lg">
            A free quote within one business day from a locally owned,
            veteran-operated crew. Serving {siteConfig.serviceArea}.
          </p>
          <ul className="mt-6 space-y-3 text-sm">
            <li className="flex items-start gap-2.5">
              <Medal
                className="mt-0.5 h-4 w-4 shrink-0 text-primary"
                aria-hidden
              />
              <span>
                Military and veteran discount on every service. Mention your
                service when you ask for a quote.
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <ShieldCheck
                className="mt-0.5 h-4 w-4 shrink-0 text-primary"
                aria-hidden
              />
              <span>
                Fully insured, with $2M in liability coverage.{" "}
                <Link href="/insurance" className={TEXT_LINK}>
                  See our insurance
                </Link>
              </span>
            </li>
          </ul>
        </div>
        <div className="lg:col-span-5">
          <QuoteCtaCard
            title="Quote my winter job"
            subtitle="Photos and a short description are all we need to start."
          />
        </div>
      </section>
    </>
  );
}

/**
 * One job at full detail: photo (or an icon-led panel when the job has no
 * photo) on one side, the pitch, detail and actions on the other. Alternate
 * rows flip sides from lg up.
 */
function JobRow({ job, flip }: { job: WinterJob; flip: boolean }) {
  const Icon = job.icon;
  const image = job.image;
  const titleId = `${job.key}-title`;

  const points = (
    <ul className="space-y-2.5 text-sm">
      {job.points.map((point) => (
        <li key={point} className="flex items-start gap-2.5">
          <Check
            className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400"
            strokeWidth={3}
            aria-hidden
          />
          {point}
        </li>
      ))}
    </ul>
  );

  return (
    <article
      id={job.key}
      aria-labelledby={titleId}
      className="grid scroll-mt-24 items-center gap-8 lg:grid-cols-2 lg:gap-14"
    >
      <div className={cn(flip && "lg:order-2")}>
        {image ? (
          <div className="relative aspect-[4/3] overflow-hidden rounded-3xl border border-surface-border">
            <Image
              src={image.src}
              alt={image.alt}
              fill
              sizes="(max-width: 1024px) 100vw, 560px"
              className="object-cover"
              style={{ objectPosition: image.focus }}
            />
          </div>
        ) : (
          <div className="relative overflow-hidden rounded-3xl border border-surface-border bg-gradient-to-br from-primary/15 via-surface/70 to-surface/40 p-7 sm:p-10">
            <Icon
              className="pointer-events-none absolute -bottom-8 -right-6 h-44 w-44 text-white/[0.04]"
              aria-hidden
            />
            <p className="eyebrow relative text-muted-foreground">
              The kind of fix we mean
            </p>
            <ul className="relative mt-5 space-y-3">
              {job.points.map((point) => (
                <li
                  key={point}
                  className="flex items-center gap-3 rounded-2xl border border-surface-border bg-background/50 px-4 py-3.5 text-sm font-medium"
                >
                  <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-emerald-400/15">
                    <Check
                      className="h-4 w-4 text-emerald-400"
                      strokeWidth={3}
                      aria-hidden
                    />
                  </span>
                  {point}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>

      <div>
        <p className="eyebrow text-sky-300">
          <Icon className="h-3.5 w-3.5" aria-hidden />
          {job.label}
        </p>
        <h3
          id={titleId}
          className="mt-3 font-display text-2xl font-bold tracking-tight text-balance sm:text-3xl"
        >
          {job.name}
        </h3>
        <p className="mt-3 text-lg leading-relaxed">{job.pitch}</p>
        <p className="mt-3 text-base leading-relaxed text-muted-foreground">
          {job.detail}
        </p>
        {image && <div className="mt-5">{points}</div>}
        <div className="mt-7 flex flex-wrap items-center gap-x-6 gap-y-3">
          <Button asChild size="lg">
            <Link href="/quote">
              Quote this job
              <ArrowRight className="h-4 w-4" aria-hidden />
            </Link>
          </Button>
          <Link
            href={job.href}
            className={cn("inline-flex items-center gap-1.5 text-sm", TEXT_LINK)}
          >
            {job.cta}
            <ArrowRight className="h-3.5 w-3.5" aria-hidden />
          </Link>
        </div>
      </div>
    </article>
  );
}
