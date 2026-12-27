import Link from "next/link";
import { metadata as currentMetadata } from "@/app/about/page";
import { SamImage } from "@/components/sam";
import { Section } from "@/components/ui2";
import { ClosingCall, PageIntro } from "@/components/v2/PageIntro";
import { PhotoSet, type PhotoSetItem } from "@/components/v2/PhotoSet";
import { SitePhoto } from "@/components/v2/photos";
import { siteConfig } from "@/lib/site";
import { ABOUT_INTRO_AFTER_NAME, ABOUT_PROMISE, ABOUT_SAM, ABOUT_STORY, ABOUT_TITLE, ABOUT_VALUES } from "@/lib/v2/about-content";
import { INSURED, VETERAN_DISCOUNT, VETERAN_LINE } from "@/lib/v2/brand";

/**
 * About, new design. Shown at "/about" on a preview device.
 * Metadata is the current page's own, imported. Static, like the current page.
 * Every sentence is the current page's (lib/v2/about-content.ts); the photos
 * are picks from the cleared list (components/v2/photos.tsx).
 */
export const metadata = currentMetadata;

const linkClass = "font-semibold text-pvs-sky underline underline-offset-4 hover:text-pvs-sky-soft";

const HALF = "(min-width: 1200px) 390px, (min-width: 640px) 33vw, 50vw";
const AT_WORK: readonly PhotoSetItem[] = [
  { photo: "squeegee", shape: "aspect-[3/2] sm:aspect-[4/5]", className: "col-span-2 sm:col-span-1", focus: "object-[45%_30%]", sizes: "(min-width: 1200px) 390px, (min-width: 640px) 33vw, 100vw" },
  { photo: "roofGutter", shape: "aspect-square sm:aspect-[4/5]", focus: "object-[65%_50%]", sizes: HALF },
  { photo: "tractorLineup", shape: "aspect-square sm:aspect-[4/5]", focus: "object-[40%_60%]", sizes: HALF },
];

export default function V2AboutPage() {
  return (
    <>
      <PageIntro title={ABOUT_TITLE}>
        {siteConfig.name} {ABOUT_INTRO_AFTER_NAME}
      </PageIntro>

      <Section>
        <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:gap-12">
          <div className="min-w-0">
            <p className="text-sm font-bold uppercase tracking-wide text-pvs-sun">{VETERAN_LINE}</p>
            <div className="mt-3 flex flex-col gap-4 text-lg text-pvs-text-body">
              {ABOUT_STORY.map((paragraph) => (
                <p key={paragraph}>{paragraph}</p>
              ))}
            </div>
            <p className="mt-6 border-l-4 border-pvs-sun pl-4 text-lg text-pvs-text-body">
              {ABOUT_PROMISE.before} <strong className="text-pvs-text-strong">{ABOUT_PROMISE.strong}</strong> {ABOUT_PROMISE.after}
            </p>
            <ul className="mt-6 flex flex-col gap-1 text-sm font-semibold text-pvs-text-strong sm:flex-row sm:flex-wrap sm:gap-x-6">
              <li>{VETERAN_DISCOUNT}</li>
              <li>{INSURED}</li>
            </ul>
          </div>
          <SitePhoto photo="crew" shape="aspect-[4/3]" focus="object-[50%_45%]" sizes="(min-width: 1200px) 576px, (min-width: 1024px) 50vw, 100vw" />
        </div>
      </Section>

      <Section aria-label="The crew at work" className="!pt-0">
        <PhotoSet items={AT_WORK} className="grid grid-cols-2 gap-3 sm:grid-cols-3" />
      </Section>

      <Section title="How we work">
        <dl className="grid gap-x-12 gap-y-6 sm:grid-cols-2">
          {ABOUT_VALUES.map((value) => (
            <div key={value.title} className="border-t border-pvs-navy-700 pt-4">
              <dt className="text-lg font-bold text-pvs-text-strong">{value.title}</dt>
              <dd className="mt-1 text-pvs-text-muted">{value.body}</dd>
            </div>
          ))}
        </dl>
      </Section>

      <Section>
        <div className="grid items-center gap-6 sm:grid-cols-[auto_minmax(0,1fr)] sm:gap-10">
          <SamImage pose="hero" size={220} className="mx-auto h-auto w-40 sm:w-52" />
          <div className="min-w-0">
            <p className="text-sm font-bold uppercase tracking-wide text-pvs-sun">{ABOUT_SAM.kicker}</p>
            <h2 className="mt-2 text-2xl font-bold text-pvs-text-strong sm:text-[32px] sm:leading-tight">{ABOUT_SAM.title}</h2>
            <p className="mt-3 max-w-2xl text-pvs-text-body">
              {ABOUT_SAM.before}{" "}
              <Link href="/seasonal-planner" className={linkClass}>
                {ABOUT_SAM.plannerLabel}
              </Link>
              {ABOUT_SAM.between}{" "}
              <Link href="/guides" className={linkClass}>
                {ABOUT_SAM.guidesLabel}
              </Link>
              .
            </p>
          </div>
        </div>
      </Section>

      <ClosingCall />
    </>
  );
}
