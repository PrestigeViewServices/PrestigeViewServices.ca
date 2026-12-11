import Image from "next/image";
import Link from "next/link";
import {
  ArrowRight,
  Check,
  Radio,
  Snowflake,
  Tractor,
  Truck,
} from "lucide-react";

/**
 * The seasonal push on the home page. Three doors, one per thing we are
 * selling hardest in deep winter: residential snow, the live tractor map,
 * and winter work (junk removal and cleanouts between storms). Each card
 * states the outcome, three proof points, and one CTA.
 *
 * File and export keep their original names because the home page imports
 * them; the content is winter only.
 */
const CARDS = [
  {
    key: "snow",
    eyebrow: "Routes running now",
    eyebrowIcon: Snowflake,
    eyebrowCls: "text-sky-300",
    title: "Residential Snow Removal",
    pitch:
      "One seasonal plan for the whole winter. Storms trigger us automatically, so your driveway is open before you need out. Joining mid-season? Ask which routes still have room.",
    points: [
      "Pembroke: cleared by tractor",
      "Petawawa: cleared by tractor",
      "City windrow and walkways available",
    ],
    img: "/images/gallery/snow-removal/tractor-cleared-driveway-sun-route-marker.webp",
    alt: "PVS tractor beside a freshly cleared driveway on a sunny winter day, with a PVS route marker at the edge",
    href: "/winter-packages",
    cta: "See snow plans",
    ring: "hover:border-sky-300/50",
    btn: "bg-gradient-primary text-white hover:brightness-110",
  },
  {
    key: "live-map",
    eyebrow: "New this winter",
    eyebrowIcon: Radio,
    eyebrowCls: "text-emerald-300",
    title: "Live Tractor Map",
    pitch:
      "Every snow event, watch our tractors clear Pembroke and Petawawa in real time. No calling to ask where we are.",
    points: [
      "GPS on every tractor",
      "Live during every storm",
      "Works on any phone",
    ],
    img: "/images/fleet/tractors-snowblowers-night-snowfall-beacons.webp",
    alt: "Two PVS tractors with snowblowers staged at night in falling snow, amber beacons lit",
    href: "/live-map",
    cta: "Open the live map",
    ring: "hover:border-emerald-300/50",
    btn: "border border-emerald-300/40 bg-emerald-400/10 text-emerald-100 hover:bg-emerald-400/20",
  },
  {
    key: "winter-work",
    eyebrow: "Between the storms",
    eyebrowIcon: Truck,
    eyebrowCls: "text-amber-300",
    title: "Junk Removal & Cleanouts",
    pitch:
      "Snow is not all we do in winter. The same insured crew hauls junk and clears out garages, basements and estates all season, so the space is yours again before spring.",
    points: [
      "Appliances, furniture and renovation waste",
      "Same-day pickup is often possible",
      "Most home cleanouts done in a day",
    ],
    img: "/images/gallery/junk-removal/truck-dump-trailer-loaded-landfill.webp",
    alt: "Pickup and dump trailer loaded high with renovation debris on a haul-away run",
    href: "/winter-work",
    cta: "See winter work",
    ring: "hover:border-amber-300/50",
    btn: "bg-amber-400 text-slate-950 hover:bg-amber-300",
  },
] as const;

export function FallWinterPromo() {
  return (
    <section className="container-max py-16 sm:py-20">
      <div className="mx-auto max-w-2xl text-center">
        <p className="eyebrow justify-center text-sky-300">
          <Snowflake className="h-3.5 w-3.5" aria-hidden />
          Snow season is here
        </p>
        <h2 className="heading-section mt-3 text-balance">
          One plan. <span className="text-gradient-season">Snow handled all winter.</span>
        </h2>
        <p className="mt-4 text-base leading-relaxed text-muted-foreground sm:text-lg">
          Homes across Petawawa and Pembroke. Snow routes are capped so
          response times hold through every storm. Between storms, the same
          crew takes on junk removal and cleanouts.
        </p>
      </div>

      <div className="mt-10 grid gap-5 lg:grid-cols-3">
        {CARDS.map((c) => (
          <article
            key={c.key}
            className={`surface-card group flex flex-col overflow-hidden ${c.ring}`}
          >
            <Link href={c.href} className="relative block aspect-[16/10]" tabIndex={-1} aria-hidden>
              <Image
                src={c.img}
                alt=""
                fill
                sizes="(max-width: 1024px) 100vw, 33vw"
                className="object-cover transition-transform duration-500 group-hover:scale-105"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/60 to-transparent" />
            </Link>
            <div className="flex flex-1 flex-col p-6">
              <p className={`eyebrow ${c.eyebrowCls}`}>
                <c.eyebrowIcon className="h-3.5 w-3.5" aria-hidden />
                {c.eyebrow}
              </p>
              <h3 className="mt-2 text-xl font-bold">{c.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                {c.pitch}
              </p>
              <ul className="mt-4 space-y-2 text-sm">
                {c.points.map((p) => {
                  const Icon =
                    p.startsWith("Pembroke") || p.startsWith("Petawawa")
                      ? Tractor
                      : Check;
                  return (
                    <li key={p} className="flex items-start gap-2">
                      <Icon className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" aria-hidden />
                      {p}
                    </li>
                  );
                })}
              </ul>
              <Link
                href={c.href}
                className={`mt-6 inline-flex h-11 items-center justify-center gap-2 rounded-full px-5 text-sm font-semibold transition ${c.btn}`}
              >
                {c.cta}
                <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" aria-hidden />
              </Link>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}
