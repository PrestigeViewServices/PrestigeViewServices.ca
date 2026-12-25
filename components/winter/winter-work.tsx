import Image from "next/image";
import Link from "next/link";
import { ArrowRight, Check, Phone, Snowflake, Truck } from "lucide-react";
import {
  customWinterJob,
  winterServiceJobs,
  type WinterJob,
  type WinterJobKey,
} from "@/lib/content/winter-work";
import { siteConfig } from "@/lib/site";
import { cn, formatPhone } from "@/lib/utils";

/**
 * "Between the storms": the home page door into /winter-work. Snow is the
 * main winter product, but on clear days the same crew, truck and trailer
 * take on junk removal, cleanouts and other real jobs. A bento of the four
 * bookable jobs, then the open-ended "job not on this list" band.
 *
 * Data lives in lib/content/winter-work.ts.
 */

/**
 * Bento shape on desktop. Row one: junk removal (2 columns) + cleanouts.
 * Row two: touch-ups + walkways (2 columns, photo on the right).
 */
const SPLIT_JOBS: WinterJobKey[] = ["junk-removal", "walkway-clearing"];
const FLIPPED_JOBS: WinterJobKey[] = ["walkway-clearing"];

const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-background";

export function WinterWorkSection({
  id,
  className,
}: {
  id?: string;
  className?: string;
}) {
  return (
    <section
      id={id}
      className={cn("container-max scroll-mt-24 py-16 sm:py-20", className)}
    >
      <div className="max-w-2xl">
        <p className="eyebrow text-amber-300">
          <Truck className="h-3.5 w-3.5" aria-hidden />
          Between the storms
        </p>
        <h2 className="heading-section mt-3 text-balance">
          The crew does not stop{" "}
          <span className="text-gradient-season">when the snow does.</span>
        </h2>
        <p className="mt-4 text-base leading-relaxed text-muted-foreground sm:text-lg">
          Snow routes come first. On the clear days in between, the same
          insured crew hauls junk, clears out garages, basements and estates,
          and takes on real jobs of any size that fit a truck and a trailer.
        </p>
      </div>

      <div className="mt-10 grid gap-5 md:grid-cols-2 lg:grid-cols-3">
        {winterServiceJobs.map((job) => (
          <WinterJobCard
            key={job.key}
            job={job}
            variant={SPLIT_JOBS.includes(job.key) ? "split" : "stacked"}
            flip={FLIPPED_JOBS.includes(job.key)}
          />
        ))}
      </div>

      <p className="mt-5 flex items-start gap-2 text-sm text-muted-foreground">
        <Snowflake
          className="mt-0.5 h-4 w-4 shrink-0 text-sky-300"
          aria-hidden
        />
        <span>
          Already on a snow plan with us? Any of these can go on the same
          account. Mention it when you ask for a quote.
        </span>
      </p>

      <WinterCustomJobBand className="mt-8" />
    </section>
  );
}

/**
 * One job as a card. The whole card is a single link (stretched from the
 * heading), so there is one tab stop and one accessible name per card.
 *
 * - "split": photo beside the copy from md up, spans two columns.
 * - "stacked": photo on top, one column.
 * - A job with no photo renders icon-led in one column, whatever the variant.
 *
 * Place inside a grid with md:grid-cols-2 (and optionally lg:grid-cols-3).
 */
export function WinterJobCard({
  job,
  variant = "stacked",
  flip = false,
  className,
}: {
  job: WinterJob;
  variant?: "split" | "stacked";
  /** Split only: photo on the right from md up. */
  flip?: boolean;
  className?: string;
}) {
  const Icon = job.icon;
  const image = job.image;
  const split = variant === "split" && image !== undefined;

  const heading = (
    <h3
      className={cn(
        "font-bold leading-snug",
        split ? "font-display text-3xl" : "text-xl",
        !image && "mt-2"
      )}
    >
      <Link
        href={job.href}
        className="outline-none transition-colors before:absolute before:inset-0 before:z-10 before:rounded-2xl before:content-[''] hover:text-sky-200 focus-visible:before:ring-2 focus-visible:before:ring-inset focus-visible:before:ring-sky-300"
      >
        {job.name}
      </Link>
    </h3>
  );

  const pitch = (
    <p
      className={cn(
        "mt-2 leading-relaxed text-muted-foreground",
        split ? "text-base" : "text-sm"
      )}
    >
      {job.pitch}
    </p>
  );

  const points = (
    <ul className="mt-4 space-y-2 text-sm">
      {job.points.map((point) => (
        <li key={point} className="flex items-start gap-2">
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

  // Decorative: the heading link already covers the whole card.
  const cta = (
    <span
      aria-hidden
      className="inline-flex h-11 items-center justify-center gap-2 rounded-full border border-surface-border bg-white/[0.03] px-5 text-sm font-semibold transition-colors group-hover:border-sky-300/50 group-hover:bg-sky-400/10 group-hover:text-sky-100"
    >
      {job.cta}
      <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
    </span>
  );

  // ---- Icon-led: no photo, so the icon carries the card. ----
  if (!image) {
    return (
      <article
        className={cn(
          "surface-card surface-card-hover group relative flex overflow-hidden",
          className
        )}
      >
        <Icon
          className="pointer-events-none absolute -bottom-8 -right-8 h-44 w-44 text-white/[0.035]"
          aria-hidden
        />
        <div className="relative flex min-w-0 flex-1 flex-col p-6">
          <span className="grid h-11 w-11 place-items-center rounded-xl bg-primary/15 text-primary">
            <Icon className="h-5 w-5" aria-hidden />
          </span>
          <p className="eyebrow mt-5 text-sky-300">{job.label}</p>
          {heading}
          {pitch}
          {points}
          <div className="mt-6 flex flex-1 items-end">{cta}</div>
        </div>
      </article>
    );
  }

  return (
    <article
      className={cn(
        "surface-card surface-card-hover group relative flex flex-col overflow-hidden",
        split && "md:col-span-2 md:grid",
        split &&
          (flip
            ? "md:grid-cols-[minmax(0,6fr)_minmax(0,5fr)]"
            : "md:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]"),
        className
      )}
    >
      <div
        className={cn(
          "relative overflow-hidden",
          split
            ? "aspect-[4/3] md:aspect-auto md:min-h-[24rem]"
            : "aspect-[16/10]",
          split && flip && "md:order-2"
        )}
      >
        <Image
          src={image.src}
          alt={image.alt}
          fill
          sizes={
            split
              ? "(max-width: 768px) 100vw, (max-width: 1024px) 45vw, 360px"
              : "(max-width: 768px) 100vw, (max-width: 1024px) 50vw, 380px"
          }
          className="object-cover transition-transform duration-500 group-hover:scale-105"
          style={{ objectPosition: image.focus }}
        />
        <div
          aria-hidden
          className="absolute inset-0 bg-gradient-to-t from-black/55 via-transparent to-transparent"
        />
        <span className="absolute bottom-4 left-4 inline-flex items-center gap-1.5 rounded-full bg-white px-3 py-1 text-xs font-bold uppercase tracking-wide text-slate-900">
          <Icon className="h-3.5 w-3.5" aria-hidden />
          {job.label}
        </span>
      </div>

      <div
        className={cn(
          "flex flex-1 flex-col p-6",
          split && "sm:p-8 md:justify-center"
        )}
      >
        {heading}
        {pitch}
        {points}
        <div className={cn("mt-6 flex", !split && "flex-1 items-end")}>
          {cta}
        </div>
      </div>
    </article>
  );
}

/**
 * The amber "job not on this list" band. Two actions: the quote form, and
 * either the /winter-work hub (default, for the home page) or a phone call
 * (hubLink={false}, for the hub page itself).
 */
export function WinterCustomJobBand({
  id,
  hubLink = true,
  className,
}: {
  id?: string;
  hubLink?: boolean;
  className?: string;
}) {
  const job = customWinterJob;
  const Icon = job.icon;
  const secondaryCls = cn(
    "inline-flex h-12 items-center justify-center gap-2 rounded-full border border-amber-300/35 px-7 text-sm font-semibold text-amber-100 transition hover:bg-amber-400/10 focus-visible:ring-amber-200",
    FOCUS_RING
  );

  return (
    <div
      id={id}
      className={cn(
        "relative scroll-mt-24 overflow-hidden rounded-3xl border border-amber-300/30 bg-gradient-to-br from-amber-400/15 via-surface/80 to-surface/60 p-7 sm:p-10",
        className
      )}
    >
      <div
        aria-hidden
        className="pointer-events-none absolute -right-16 -top-24 h-64 w-64 rounded-full bg-amber-400/15 blur-3xl"
      />
      <div className="relative grid gap-8 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] lg:items-center">
        <div>
          <p className="eyebrow text-amber-300">
            <Icon className="h-3.5 w-3.5" aria-hidden />
            {job.label}
          </p>
          <h3 className="mt-3 font-display text-3xl font-bold tracking-normal text-balance sm:text-4xl">
            {job.name}
          </h3>
          <p className="mt-3 max-w-xl text-base leading-relaxed text-muted-foreground">
            {job.pitch}
          </p>
          <ul className="mt-5 flex flex-col gap-2 text-sm sm:flex-row sm:flex-wrap sm:gap-x-6">
            {job.points.map((point) => (
              <li key={point} className="flex items-start gap-2">
                <Check
                  className="mt-0.5 h-4 w-4 shrink-0 text-amber-300"
                  strokeWidth={3}
                  aria-hidden
                />
                {point}
              </li>
            ))}
          </ul>
        </div>

        <div className="flex flex-col gap-3 sm:flex-row lg:flex-col">
          <Link
            href={job.href}
            className={cn(
              "inline-flex h-12 items-center justify-center gap-2 rounded-full bg-amber-400 px-7 text-sm font-bold text-slate-950 transition hover:bg-amber-300 focus-visible:ring-amber-200",
              FOCUS_RING
            )}
          >
            {job.cta}
            <ArrowRight className="h-4 w-4" aria-hidden />
          </Link>
          {hubLink ? (
            <Link href="/winter-work" className={secondaryCls}>
              See all winter work
            </Link>
          ) : (
            <a
              href={`tel:${formatPhone(siteConfig.phone)}`}
              className={secondaryCls}
            >
              <Phone className="h-4 w-4" aria-hidden />
              Call {siteConfig.phoneDisplay}
            </a>
          )}
        </div>
      </div>
    </div>
  );
}
