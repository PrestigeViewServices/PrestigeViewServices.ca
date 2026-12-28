import type { ReactNode } from "react";
import Link from "next/link";
import { ArrowLeft, Check, Phone } from "lucide-react";
import { Button } from "@/components/ui2";
import { snowTown } from "@/lib/content/snow-coverage";
import type { ServiceArea } from "@/lib/content/service-areas";
import { siteConfig } from "@/lib/site";
import { telHref } from "@/lib/v2/brand";

/**
 * The parts the town pages, the service-in-a-town pages and the gallery pages
 * share. Same look as the service page (app/(v2)/v2/services/[slug]/page.tsx).
 */
export const quietLink = "inline-flex min-h-12 items-center font-semibold text-pvs-sky underline underline-offset-4 hover:text-pvs-sky-soft";

export function BackLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} className={`${quietLink} gap-2`}>
      <ArrowLeft aria-hidden className="h-4 w-4 shrink-0" />
      {children}
    </Link>
  );
}

export function PageHeading({ children }: { children: ReactNode }) {
  return <h1 className="text-[2rem] font-extrabold leading-tight tracking-tight text-pvs-text-strong sm:text-5xl">{children}</h1>;
}

/** The outlined quote button and the phone. The one yellow button is the header's. */
export function QuoteAndCall({ href, label }: { href: string; label: string }) {
  return (
    <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
      <Button asChild variant="secondary" size="lg">
        <Link href={href}>{label}</Link>
      </Button>
      <Button asChild variant="ghost" size="lg">
        <a href={telHref()}>
          <Phone aria-hidden className="mr-2 h-5 w-5 shrink-0 text-pvs-sky" />
          {siteConfig.phoneDisplay}
        </a>
      </Button>
    </div>
  );
}

export function TickList({ title, items }: { title: string; items: readonly string[] }) {
  if (!items.length) return null;
  return (
    <div>
      <h2 className="text-lg font-bold text-pvs-text-strong">{title}</h2>
      <ul className="mt-3 flex flex-col gap-2">
        {items.map((item) => (
          <li key={item} className="flex items-start gap-2 text-pvs-text-body">
            <Check aria-hidden className="mt-1 h-4 w-4 shrink-0 text-pvs-grass" strokeWidth={3} />
            {item}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Parts of a town, as plain text: they are not links, so they do not look like links. */
export function PlaceList({ title, places }: { title: string; places: readonly string[] }) {
  if (!places.length) return null;
  return (
    <div>
      <h2 className="text-lg font-bold text-pvs-text-strong">{title}</h2>
      <ul className="mt-3 divide-y divide-pvs-navy-700 border-y border-pvs-navy-700">
        {places.map((place) => (
          <li key={place} className="py-2 text-pvs-text-body">
            {place}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function Paragraphs({ items }: { items: readonly string[] }) {
  return (
    <div className="flex max-w-3xl flex-col gap-4 text-lg text-pvs-text-body">
      {items.map((p) => (
        <p key={p.slice(0, 40)}>{p}</p>
      ))}
    </div>
  );
}

/** The Petawawa pages' discount line. The words are the current pages' own. */
export function GarrisonDiscount({ title, on }: { title: string; on: string }) {
  return (
    <p className="max-w-3xl border-l-4 border-pvs-sun pl-4 text-lg text-pvs-text-body">
      <strong className="text-pvs-text-strong">{title}</strong> PVS is veteran operated. Serving members, veterans, military families, and first responders save 10% on {on}. Not combinable with other offers above 10%. Mention your service when you request a quote.
    </p>
  );
}

/** Snow in a town that is on a snow route. Shows nothing for the other towns. */
export function TownSnow({ area, detail }: { area: ServiceArea; detail: "short" | "full" }) {
  const snow = area.snowStatus ? snowTown(area.slug) : undefined;
  if (!snow) return null;
  const growing = area.snowStatus === "expanding";
  return (
    <div className="max-w-3xl">
      <h2 className="text-2xl font-bold text-pvs-text-strong sm:text-[32px] sm:leading-tight">{snow.headline}</h2>
      <p className="mt-3 text-lg text-pvs-text-body">
        {detail === "full" ? `${snow.body} ` : null}
        {growing ? `Our snow routes now reach ${area.name} and spots are limited while the route grows.` : "Routes are capped, so reserve before they fill."}
      </p>
      <p className="mt-2 flex flex-wrap gap-x-6">
        <Link href="/winter-packages" className={quietLink}>
          See snow plans
        </Link>
        <Link href="/live-map" className={quietLink}>
          See the tractors on the live map
        </Link>
      </p>
    </div>
  );
}

export function Questions({ items }: { items: readonly { q: string; a: string }[] }) {
  return (
    <div className="flex flex-col">
      {items.map((item) => (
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
  );
}

export type RowLink = { href: string; title: string; text?: string };

/** Links with a line under each, one per row. */
export function LinkRows({ items }: { items: readonly RowLink[] }) {
  return (
    <ul className="divide-y divide-pvs-navy-700 border-y border-pvs-navy-700">
      {items.map((item) => (
        <li key={item.href}>
          <Link href={item.href} className="pvs-press group flex min-h-16 flex-col justify-center py-3 hover:bg-pvs-navy-900">
            <span className="font-bold text-pvs-text-strong underline-offset-4 group-hover:underline">{item.title}</span>
            {item.text ? <span className="text-pvs-text-muted">{item.text}</span> : null}
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** Short links side by side. */
export function LinkPills({ items }: { items: readonly RowLink[] }) {
  return (
    <ul className="flex flex-wrap gap-2">
      {items.map((item) => (
        <li key={item.href} className="max-w-full">
          <Link href={item.href} className="pvs-press inline-flex min-h-12 items-center rounded-3xl border border-pvs-navy-600 px-5 py-2 font-semibold text-pvs-text-strong hover:bg-pvs-navy-800">
            {item.title}
          </Link>
        </li>
      ))}
    </ul>
  );
}
