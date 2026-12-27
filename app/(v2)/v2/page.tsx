import Link from "next/link";
import { cookies } from "next/headers";
import { ArrowRight, Check, Phone } from "lucide-react";
import { metadata as currentHomeMetadata } from "@/app/page";
import { Button, Section } from "@/components/ui2";
import { HouseBuilder } from "@/components/v2/home/HouseBuilder";
import { HouseScene } from "@/components/v2/home/HouseScene";
import { SnowFall } from "@/components/v2/home/SnowFall";
import { SitePhoto, type SitePhotoKey } from "@/components/v2/photos";
import { homeFaqs } from "@/lib/content/faq";
import { serviceAreas } from "@/lib/content/service-areas";
import { getSiteContent } from "@/lib/site-content";
import { siteConfig } from "@/lib/site";
import { UI_V2_COOKIE, previewSecret, verifyPreviewToken } from "@/lib/ui-v2";
import { INSURED, VETERAN_DISCOUNT, VETERAN_LINE, telHref } from "@/lib/v2/brand";
import { HOME_REASONS, HOME_SERVICE_GROUPS, VETERAN_CALLOUT } from "@/lib/v2/home-content";
import { seasonFor } from "@/lib/v2/season";

/**
 * The new home page. Shown at "/" on a preview device; built at /v2.
 *
 * Title, description, canonical address and Open Graph are the current home
 * page's own, imported, so they cannot drift apart. The current home page is
 * rendered on request (the owner can edit its headline), and so is this one.
 */
export const dynamic = "force-dynamic";
export const metadata = currentHomeMetadata;

const SCENE_LABEL: Record<string, string> = {
  winter: "A snowy evening: a PVS tractor clears the driveway of a house with its lights on",
  spring: "A spring evening: a house with a freshly cut lawn and trimmed hedges",
  summer: "A summer evening: a house with a striped lawn and trimmed hedges",
  fall: "A fall evening: a house among golden trees with a tidy lawn",
};

const STRIP: { photo: SitePhotoKey; shape: string; focus?: string }[] = [
  { photo: "aerialDriveway", shape: "col-span-2 aspect-[4/3] sm:aspect-[16/9]" },
  { photo: "nightPlume", shape: "aspect-square sm:aspect-auto sm:h-full", focus: "object-[60%_55%]" },
  { photo: "crew", shape: "aspect-square sm:aspect-[4/3]", focus: "object-[50%_45%]" },
  { photo: "tractorLineup", shape: "aspect-square sm:aspect-[4/3]", focus: "object-[50%_62%]" },
  { photo: "aerialStreet", shape: "aspect-square sm:aspect-[4/3]", focus: "object-[50%_25%]" },
];

export default async function V2HomePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [content, params, jar] = await Promise.all([getSiteContent(), searchParams, cookies()]);
  const season = seasonFor();
  // "?snow=1" lets the owner see the falling snow on a clear day. Preview devices only:
  // for everyone else snow falls only when the weather feed says so.
  const isPreview = await verifyPreviewToken(jar.get(UI_V2_COOKIE)?.value, previewSecret());
  const forceSnow = isPreview && params.snow === "1" && season === "winter";

  const faqJsonLd = {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: homeFaqs.map((it) => ({
      "@type": "Question",
      name: it.q,
      acceptedAnswer: { "@type": "Answer", text: it.a },
    })),
  };

  return (
    <>
      {/* 1. The scene. It follows the season; the text says what PVS does, in the owner's own words. */}
      <section className="relative flex flex-col overflow-hidden bg-pvs-navy-900" aria-labelledby="home-heading">
        {/* On a phone: headline, then the scene, then the rest. On a wide screen: all the words above the scene, in two columns. */}
        <div className="contents lg:order-1 lg:mx-auto lg:grid lg:w-full lg:max-w-[1200px] lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] lg:items-center lg:gap-x-12 lg:px-8 lg:pt-14">
          <div className="relative z-10 order-1 px-4 pt-8 sm:px-6 sm:pt-10 lg:p-0">
            <h1 id="home-heading" className="text-[2rem] font-extrabold leading-[1.1] tracking-tight text-pvs-text-strong sm:text-5xl lg:text-[3.5rem]">
              {content.hero.headlineTop} <span className="text-pvs-sun">{content.hero.headlineAccent}</span>
            </h1>
          </div>
          <div className="relative z-10 order-3 min-w-0 bg-pvs-navy-950 px-4 pb-10 pt-6 sm:px-6 lg:bg-transparent lg:p-0">
            <p className="text-lg text-pvs-text-body">{content.hero.subtext}</p>
            <ul className="mt-4 flex flex-col gap-1 text-sm font-semibold text-pvs-text-strong sm:flex-row sm:flex-wrap sm:gap-x-5">
              {[VETERAN_LINE, VETERAN_DISCOUNT, INSURED].map((line) => (
                <li key={line} className="flex items-center gap-2">
                  <Check aria-hidden className="h-4 w-4 shrink-0 text-pvs-grass" strokeWidth={3} />
                  {line}
                </li>
              ))}
            </ul>
            <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
              <Button asChild variant="secondary" size="lg">
                <a href="#build">
                  Build your request on the house
                  <ArrowRight aria-hidden className="ml-2 h-5 w-5 shrink-0" />
                </a>
              </Button>
              <Button asChild variant="ghost" size="lg">
                <a href={telHref()}>
                  <Phone aria-hidden className="mr-2 h-5 w-5 shrink-0 text-pvs-sky" />
                  {siteConfig.phoneDisplay}
                </a>
              </Button>
            </div>
          </div>
        </div>
        {/* The scene. Its box has a fixed shape at every width, so the drawing never moves the page.
            The sky is the section's own colour, so headline and scene read as one picture. On a wide
            screen the house sits at the right edge of the page column and the land runs edge to edge. */}
        <div className="relative order-2 mt-2 aspect-[5/4] w-full sm:aspect-auto sm:h-[400px] lg:mt-0 lg:h-[420px]">
          <HouseScene
            season={season}
            lightsOn={season === "winter"}
            tractor={season === "winter"}
            align="right"
            label={SCENE_LABEL[season]}
            className="absolute inset-y-0 left-0 h-full w-full overflow-visible lg:w-[calc(100%_-_max(0px,(100vw_-_1200px)/2))]"
          />
        </div>
        {season === "winter" ? <SnowFall force={forceSnow} /> : null}
      </section>

      {/* 2. Real work, straight away. */}
      <Section className="!pb-4" aria-label="Photos of PVS at work">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:grid-rows-[auto_auto]">
          {STRIP.map((item, i) => (
            <SitePhoto
              key={item.photo}
              photo={item.photo}
              shape={item.shape}
              focus={item.focus}
              sizes={i === 0 ? "(min-width: 1200px) 790px, (min-width: 640px) 66vw, 100vw" : "(min-width: 1200px) 390px, (min-width: 640px) 33vw, 50vw"}
              className={i === 1 ? "sm:row-span-1" : undefined}
            />
          ))}
        </div>
        <p className="mt-3 text-sm text-pvs-text-muted">
          Our own crew and tractors, on real jobs in the Valley.{" "}
          <Link href="/our-work" className="font-semibold text-pvs-sky underline underline-offset-4 hover:text-pvs-sky-soft">
            See more of our work
          </Link>
        </p>
      </Section>

      {/* 3. The house builder. */}
      <Section id="build" title="Tap the house. Build your request." intro="Pick the parts you want looked after. We turn your list into a written quote. No prices to puzzle over, no obligation." className="scroll-mt-28">
        <HouseBuilder season={season} />
      </Section>

      {/* 4. Why PVS. The current site's own six reasons, word for word. */}
      <Section title="Built to be the #1 snow removal company in town. Here is why." intro="Anyone can say they are the best and the fastest. We would rather show you. Six things we do in Petawawa and Pembroke that you can check for yourself this winter.">
        <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)] lg:gap-12">
          <ol className="grid gap-x-10 gap-y-6 sm:grid-cols-2">
            {HOME_REASONS.map((reason, i) => (
              <li key={reason.title} className="flex gap-4">
                <span aria-hidden className="mt-1 text-2xl font-extrabold leading-none text-pvs-sun">
                  {i + 1}
                </span>
                <div className="min-w-0">
                  <h3 className="font-bold text-pvs-text-strong">{reason.title}</h3>
                  <p className="mt-1 text-pvs-text-muted">{reason.body}</p>
                  {reason.link ? (
                    <Link href={reason.link.href} className="mt-1 inline-flex min-h-12 items-center font-semibold text-pvs-sky underline underline-offset-4 hover:text-pvs-sky-soft">
                      {reason.link.label}
                    </Link>
                  ) : null}
                </div>
              </li>
            ))}
          </ol>
          <SitePhoto photo="tractorLineup" shape="aspect-[4/3] lg:aspect-[3/4]" focus="object-[50%_60%]" sizes="(min-width: 1024px) 352px, 100vw" />
        </div>
        <div className="mt-6 flex flex-col gap-3 sm:flex-row">
          <Button asChild variant="secondary">
            <Link href="/winter-packages">See snow plans</Link>
          </Button>
          <Button asChild variant="ghost">
            <Link href="/live-map">Watch the live map</Link>
          </Button>
        </div>
      </Section>

      {/* 5. Services, each with a real photo. */}
      <Section title="One crew. Every season." intro="Snow in winter, lawns and exteriors the rest of the year, and the jobs in between.">
        <div className="grid gap-x-6 gap-y-10 sm:grid-cols-2">
          {HOME_SERVICE_GROUPS.map((group) => (
            <article key={group.title} className="min-w-0">
              <SitePhoto photo={group.photo} shape="aspect-[16/10]" focus={group.focus} sizes="(min-width: 1200px) 576px, (min-width: 640px) 50vw, 100vw" />
              <h3 className="mt-4 text-xl font-bold text-pvs-text-strong">{group.title}</h3>
              <p className="mt-1 text-pvs-text-muted">{group.body}</p>
              <ul className="mt-2 flex flex-wrap gap-x-5">
                {group.links.map((link) => (
                  <li key={link.href}>
                    <Link href={link.href} className="inline-flex min-h-12 items-center font-semibold text-pvs-sky underline underline-offset-4 hover:text-pvs-sky-soft">
                      {link.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </article>
          ))}
        </div>
        <p className="mt-6">
          <Link href="/services" className="inline-flex min-h-12 items-center font-semibold text-pvs-text-strong underline underline-offset-4">
            See every service
          </Link>
        </p>
      </Section>

      {/* 6. Before and after: one real pair, the same window. */}
      <Section title="The same window, before and after" intro="One window and the siding around it, before and after a wash.">
        <div className="grid gap-3 sm:grid-cols-2">
          {(["windowBefore", "windowAfter"] as const).map((key) => (
            <figure key={key} className="min-w-0">
              <SitePhoto photo={key} shape="aspect-[4/3]" sizes="(min-width: 1200px) 580px, (min-width: 640px) 50vw, 100vw" />
              <figcaption className="mt-2 text-sm font-bold uppercase tracking-wide text-pvs-text-muted">{key === "windowBefore" ? "Before" : "After"}</figcaption>
            </figure>
          ))}
        </div>
      </Section>

      {/* 7. Veteran operated, stated plainly, in the site's existing words. */}
      <Section>
        <div className="grid items-center gap-8 lg:grid-cols-2 lg:gap-12">
          <SitePhoto photo="crew" shape="aspect-[4/3]" focus="object-[50%_45%]" sizes="(min-width: 1200px) 576px, (min-width: 1024px) 50vw, 100vw" />
          <div className="min-w-0">
            <p className="text-sm font-bold uppercase tracking-wide text-pvs-sun">{VETERAN_LINE}</p>
            <h2 className="mt-2 text-2xl font-bold text-pvs-text-strong sm:text-[32px] sm:leading-tight">{VETERAN_CALLOUT.title}</h2>
            <p className="mt-3 text-pvs-text-body">{VETERAN_CALLOUT.body}</p>
            <ul className="mt-4 flex flex-col gap-2">
              {VETERAN_CALLOUT.points.map((point) => (
                <li key={point} className="flex items-start gap-2 text-pvs-text-body">
                  <Check aria-hidden className="mt-1 h-4 w-4 shrink-0 text-pvs-grass" strokeWidth={3} />
                  {point}
                </li>
              ))}
            </ul>
            <p className="mt-4 text-sm text-pvs-text-muted">{VETERAN_CALLOUT.note}</p>
            <Link href="/about" className="mt-2 inline-flex min-h-12 items-center font-semibold text-pvs-sky underline underline-offset-4 hover:text-pvs-sky-soft">
              Meet the crew
            </Link>
          </div>
        </div>
      </Section>

      {/* 8. Where we work. */}
      <Section title="Across the Ottawa Valley" intro={homeFaqs[0]?.a}>
        <ul className="flex flex-wrap gap-2">
          {serviceAreas.map((area) => (
            <li key={area.slug}>
              <Link
                href={`/service-areas/${area.slug}`}
                className="pvs-press inline-flex min-h-12 items-center rounded-full border border-pvs-navy-600 px-5 font-semibold text-pvs-text-strong hover:bg-pvs-navy-800"
              >
                {area.name}
              </Link>
            </li>
          ))}
        </ul>
        <p className="mt-6 text-pvs-text-muted">
          Want to know what neighbours say?{" "}
          <a href={siteConfig.googleReviewUrl} target="_blank" rel="noopener noreferrer" className="font-semibold text-pvs-sky underline underline-offset-4 hover:text-pvs-sky-soft">
            Read or leave a Google review
          </a>{" "}
          or see our{" "}
          <Link href="/reviews" className="font-semibold text-pvs-sky underline underline-offset-4 hover:text-pvs-sky-soft">
            reviews page
          </Link>
          .
        </p>
      </Section>

      {/* 9. Questions. The same six as the current home page, with the same search-engine markup. */}
      <Section narrow title="Common questions">
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(faqJsonLd) }} />
        <div className="flex flex-col">
          {homeFaqs.map((item) => (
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
        <p className="mt-4">
          <Link href="/faq" className="inline-flex min-h-12 items-center font-semibold text-pvs-sky underline underline-offset-4 hover:text-pvs-sky-soft">
            More questions and answers
          </Link>
        </p>
      </Section>

      {/* 10. The closing call. */}
      <Section narrow className="text-center">
        <h2 className="text-2xl font-bold text-pvs-text-strong sm:text-[32px] sm:leading-tight">Tell us what you need</h2>
        <p className="mx-auto mt-3 max-w-2xl text-pvs-text-body">
          Snow routes are capped so response times hold through every storm, and we add homes mid-season when a route has room. Junk removal, cleanouts and winter jobs are booking now between storms. Tell us what you need and we will quote it within one business day.
        </p>
        <div className="mt-6 flex flex-col items-center justify-center gap-3 sm:flex-row">
          <Button asChild variant="secondary" size="lg" className="border-pvs-sun text-pvs-sun hover:bg-pvs-navy-700">
            <Link href="/quote">Get a free quote</Link>
          </Button>
          <Button asChild variant="ghost" size="lg">
            <a href={telHref()}>
              <Phone aria-hidden className="mr-2 h-5 w-5 text-pvs-sky" />
              Call {siteConfig.phoneDisplay}
            </a>
          </Button>
        </div>
      </Section>
    </>
  );
}
