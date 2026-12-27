import Link from "next/link";
import { metadata as currentMetadata } from "@/app/faq/page";
import { Section } from "@/components/ui2";
import { ClosingCall, PageIntro } from "@/components/v2/PageIntro";
import { homeFaqs, serviceFaqs } from "@/lib/content/faq";
import { getService } from "@/lib/content/services";
import { siteConfig } from "@/lib/site";
import { telHref } from "@/lib/v2/brand";

/**
 * Questions and answers, new design. Shown at "/faq" on a preview device.
 * Metadata is the current page's own, imported, and the breadcrumb markup is
 * the same. Static, like the current page. Every question and answer comes
 * from lib/content/faq.ts.
 */
export const metadata = currentMetadata;

function titleFromSlug(slug: string): string {
  return slug
    .split("-")
    .map((w) => w[0].toUpperCase() + w.slice(1))
    .join(" ");
}

export default function V2FaqPage() {
  const groups = [
    { title: "The Basics", items: homeFaqs },
    ...Object.entries(serviceFaqs).map(([slug, items]) => ({ title: getService(slug)?.name ?? titleFromSlug(slug), items })),
  ];
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Home", item: siteConfig.url },
      { "@type": "ListItem", position: 2, name: "FAQ", item: `${siteConfig.url}/faq` },
    ],
  };
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      <PageIntro title="Every question, one page">
        Everything Ottawa Valley homeowners ask us, from cut heights to snow triggers, answered the way we&apos;d answer on your doorstep.
      </PageIntro>
      <Section narrow>
        <p className="mb-8 text-pvs-text-body">
          Can&apos;t find your question below? Call the crew at{" "}
          <a href={telHref()} className="font-semibold text-pvs-sky underline underline-offset-4">
            {siteConfig.phoneDisplay}
          </a>{" "}
          or use the{" "}
          <Link href="/contact" className="font-semibold text-pvs-sky underline underline-offset-4">
            contact page
          </Link>
          . Real questions from real neighbours are how this page grows.
        </p>
        <div className="flex flex-col gap-10">
          {groups.map((group) => (
            <section key={group.title} aria-label={group.title}>
              <h2 className="text-xl font-bold text-pvs-text-strong">{group.title}</h2>
              <div className="mt-2 flex flex-col">
                {group.items.map((item) => (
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
            </section>
          ))}
        </div>
      </Section>
      <ClosingCall />
    </>
  );
}
