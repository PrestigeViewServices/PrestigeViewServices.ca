import Link from "next/link";
import { Button, Section } from "@/components/ui2";
import { SitePhoto } from "@/components/v2/photos";
import { HOME_REASONS } from "@/lib/v2/home-content";

/**
 * "Built to be the #1 snow removal company in town. Here is why."
 * The current site's own heading and its six checkable reasons, word for word
 * (components/home/why-number-one.tsx). It is not a bare "#1" claim, and no
 * new claim may be added here. Used on the home page and the snow passes page.
 */
export function SixReasons({ links = true }: { links?: boolean }) {
  return (
    <Section
      title="Built to be the #1 snow removal company in town. Here is why."
      intro="Anyone can say they are the best and the fastest. We would rather show you. Six things we do in Petawawa and Pembroke that you can check for yourself this winter."
    >
      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)] lg:gap-12">
        <ol className="grid gap-x-10 gap-y-6 sm:grid-cols-2">
          {HOME_REASONS.map((reason, i) => (
            <li key={reason.title} className="flex gap-4">
              <span
                aria-hidden
                className="mt-1 text-2xl font-extrabold leading-none text-pvs-sun"
              >
                {i + 1}
              </span>
              <div className="min-w-0">
                <h3 className="font-bold text-pvs-text-strong">
                  {reason.title}
                </h3>
                <p className="mt-1 text-pvs-text-muted">{reason.body}</p>
                {reason.link ? (
                  <Link
                    href={reason.link.href}
                    className="mt-1 inline-flex min-h-12 items-center font-semibold text-pvs-sky underline underline-offset-4 hover:text-pvs-sky-soft"
                  >
                    {reason.link.label}
                  </Link>
                ) : null}
              </div>
            </li>
          ))}
        </ol>
        <SitePhoto
          photo="tractorLineup"
          shape="aspect-[4/3] lg:aspect-[3/4]"
          focus="object-[50%_60%]"
          sizes="(min-width: 1024px) 352px, 100vw"
        />
      </div>
      {links ? (
        <div className="mt-6 flex flex-col gap-3 sm:flex-row">
          <Button asChild variant="secondary">
            <Link href="/winter-packages">See snow plans</Link>
          </Button>
          <Button asChild variant="ghost">
            <Link href="/live-map">Watch the live map</Link>
          </Button>
        </div>
      ) : null}
    </Section>
  );
}
