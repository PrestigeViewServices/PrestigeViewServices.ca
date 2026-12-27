import Link from "next/link";
import { metadata as currentMetadata } from "@/app/service-areas/page";
import { Section } from "@/components/ui2";
import { ClosingCall, PageIntro } from "@/components/v2/PageIntro";
import { SitePhoto } from "@/components/v2/photos";
import { serviceAreas } from "@/lib/content/service-areas";
import { siteConfig } from "@/lib/site";
import { SERVICE_AREA_PLAIN } from "@/lib/v2/brand";

/**
 * Where PVS works, new design. Shown at "/service-areas" on a preview device.
 * Metadata is the current page's own, imported, and the list markup for
 * search engines is the same. Static, like the current page. Town names,
 * taglines and intros come from lib/content/service-areas.ts.
 */
export const metadata = currentMetadata;

export default function V2ServiceAreasPage() {
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "ItemList",
    name: "PVS Service Areas",
    itemListElement: serviceAreas.map((a, i) => ({
      "@type": "ListItem",
      position: i + 1,
      name: `${a.name}, ${a.region}`,
      url: `${siteConfig.url}/service-areas/${a.slug}`,
    })),
  };
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      <PageIntro title={SERVICE_AREA_PLAIN}>
        PVS is based in Petawawa and routes crews across the Valley year-round. Pick your town below for a localized service overview.
      </PageIntro>
      <Section>
        <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)] lg:gap-12">
          <ul className="min-w-0 divide-y divide-pvs-navy-700 border-y border-pvs-navy-700">
            {serviceAreas.map((area) => (
              <li key={area.slug}>
                <Link href={`/service-areas/${area.slug}`} className="pvs-press group flex min-h-16 flex-col justify-center py-4 hover:bg-pvs-navy-900">
                  <span className="text-lg font-bold text-pvs-text-strong underline-offset-4 group-hover:underline">{area.name}</span>
                  <span className="font-semibold text-pvs-text-body">{area.tagline}</span>
                  <span className="mt-1 text-pvs-text-muted">{area.intro}</span>
                </Link>
              </li>
            ))}
          </ul>
          <SitePhoto photo="aerialStreet" shape="aspect-[4/3] lg:aspect-[3/4]" sizes="(min-width: 1024px) 352px, 100vw" className="lg:sticky lg:top-32" />
        </div>
      </Section>
      <ClosingCall />
    </>
  );
}
