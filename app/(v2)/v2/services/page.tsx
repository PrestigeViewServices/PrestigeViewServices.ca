import Link from "next/link";
import { metadata as currentMetadata } from "@/app/services/page";
import { Section } from "@/components/ui2";
import { ClosingCall, PageIntro } from "@/components/v2/PageIntro";
import { SitePhoto, type SitePhotoKey } from "@/components/v2/photos";
import { services } from "@/lib/content/services";

/**
 * All services, new design. Shown at "/services" on a preview device.
 * Metadata is the current page's own, imported. Static, like the current page.
 * Group names and blurbs are the current page's (app/services/page.tsx);
 * each service's name and line come from lib/content/services.ts.
 */
export const metadata = currentMetadata;

const GROUPS: { id: string; title: string; blurb: string; source: string; photo: SitePhotoKey; focus?: string }[] = [
  { id: "snow-and-ice", title: "Snow & Ice", blurb: "Residential snow removal, seasonal contracts, walkway clearing, Ottawa Valley winters handled.", source: "snowland", photo: "aerialDriveway" },
  { id: "exterior-cleaning", title: "Exterior Cleaning", blurb: "Streak-free windows, gutter clearing, pressure washing, and house-side touch-ups.", source: "clearview", photo: "sidingAfter", focus: "object-[50%_40%]" },
  { id: "lawn-care", title: "Lawn Care", blurb: "Recurring mowing, seasonal cleanups, aeration, and turf health.", source: "lawnpros", photo: "lawnStripes", focus: "object-[50%_60%]" },
];

export default function V2ServicesPage() {
  return (
    <>
      <PageIntro title="All services">One crew for every season. Bundle two or more on a recurring schedule for better rates and a single point of contact.</PageIntro>
      {GROUPS.map((group) => {
        const list = services.filter((s) => s.division === group.source);
        if (list.length === 0) return null;
        return (
          <Section key={group.id} id={group.id} className="scroll-mt-28">
            <div className="grid gap-8 lg:grid-cols-[minmax(0,20rem)_minmax(0,1fr)] lg:gap-12">
              <div className="min-w-0">
                <h2 className="text-2xl font-bold text-pvs-text-strong sm:text-[32px] sm:leading-tight">{group.title}</h2>
                <p className="mt-2 text-pvs-text-muted">{group.blurb}</p>
                <SitePhoto photo={group.photo} shape="mt-4 aspect-[4/3]" focus={group.focus} sizes="(min-width: 1024px) 320px, 100vw" />
              </div>
              <ul className="min-w-0 self-start divide-y divide-pvs-navy-700 border-y border-pvs-navy-700">
                {list.map((s) => (
                  <li key={s.slug}>
                    <Link href={`/services/${s.slug}`} className="pvs-press group flex min-h-16 flex-col justify-center py-3 hover:bg-pvs-navy-900">
                      <span className="font-bold text-pvs-text-strong underline-offset-4 group-hover:underline">{s.name}</span>
                      <span className="text-pvs-text-muted">{s.shortDescription}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          </Section>
        );
      })}
      <ClosingCall />
    </>
  );
}
