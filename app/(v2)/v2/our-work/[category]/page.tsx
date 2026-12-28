import Link from "next/link";
import { notFound } from "next/navigation";
import { generateMetadata, generateStaticParams } from "@/app/our-work/[category]/page";
import { PhotoCta } from "@/components/photos";
import { Section } from "@/components/ui2";
import { ClosingCall } from "@/components/v2/PageIntro";
import { ServicePhotos } from "@/components/v2/ServicePhotos";
import { BackLink, LinkPills, PageHeading, quietLink } from "@/components/v2/TownParts";
import { getWorkCategory, workCategories } from "@/lib/content/work-categories";
import { PHOTO_SERVICES, pairsForService, photosForService } from "@/lib/photos/manifest";
import { siteConfig } from "@/lib/site";
import { photoServiceForCategory, plain } from "@/lib/v2/town-content";

/**
 * One kind of work, new design. Shown at "/our-work/<category>" on a preview
 * device.
 *
 * The list of pages, the title, the description, the canonical address and
 * Open Graph are the current page's own functions, and the search-engine
 * markup is the same (tests/v2-towns.test.ts). The photos are the photo
 * system's cleared ones for this service (lib/photos/manifest.ts), true before
 * and after pairs first. The category's own photo list is not read.
 */
export { generateMetadata, generateStaticParams };

export default async function V2WorkCategoryPage(props: { params: Promise<{ category: string }> }) {
  const params = await props.params;
  const category = getWorkCategory(params.category);
  if (!category) notFound();

  const from = PHOTO_SERVICES.find((s) => s.slug === photoServiceForCategory(category.slug));
  const pairs = from ? pairsForService(from.slug) : [];
  const inPairs = new Set(pairs.flatMap((p) => [p.beforeId, p.afterId]));
  const photos = from ? photosForService(from.slug).filter((p) => !inPairs.has(p.id)) : [];

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Home", item: siteConfig.url },
      { "@type": "ListItem", position: 2, name: "Our Work", item: `${siteConfig.url}/our-work` },
      { "@type": "ListItem", position: 3, name: category.name, item: `${siteConfig.url}/our-work/${category.slug}` },
    ],
  };

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />

      <Section className="!pb-6 !pt-6">
        <BackLink href="/our-work">All our work</BackLink>
        <div className="mt-2">
          <PageHeading>{category.name}</PageHeading>
          <p className="mt-3 max-w-2xl text-lg text-pvs-text-body">{plain(category.description)}</p>
        </div>
      </Section>

      <Section className="!pb-10 !pt-2">
        {from && pairs.length + photos.length ? (
          <>
            <h2 className="sr-only">Photos</h2>
            <ServicePhotos pairs={pairs} photos={photos} service={from.slug} serviceLabel={from.label} />
            <div className="mt-6 flex flex-wrap items-center gap-x-6 gap-y-3">
              <PhotoCta service={from.slug} id={`gallery-${category.slug}`} from="photo" serviceLabel={category.name} />
              <Link href={`/services/${from.slug}`} className={quietLink}>
                What the service includes
              </Link>
            </div>
          </>
        ) : (
          <p className="text-lg text-pvs-text-body">Fresh photos coming soon.</p>
        )}
      </Section>

      <Section title="Other work" className="!py-8">
        <LinkPills items={workCategories.filter((c) => c.slug !== category.slug).map((c) => ({ href: `/our-work/${c.slug}`, title: c.name }))} />
      </Section>

      <ClosingCall />
    </>
  );
}
