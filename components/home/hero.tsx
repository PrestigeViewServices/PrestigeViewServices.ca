"use client";

import Link from "next/link";
import Image from "next/image";
import { motion, useScroll, useTransform, useReducedMotion } from "framer-motion";
import {
  ArrowRight,
  Phone,
  ShieldCheck,
  MapPin,
  Star,
  Medal,
  Snowflake,
  Tractor,
  Radio,
  Truck,
  Sparkles,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { siteConfig } from "@/lib/site";
import { DEFAULT_HERO, type HeroContent } from "@/lib/site-content";
import { formatPhone } from "@/lib/utils";
import { QuoteCtaCard } from "@/components/home/quote-cta-card";

/**
 * Hero, full-width rotation of real job photos with a navy overlay. Copy +
 * CTAs render statically (instant for paid traffic); photos crossfade every
 * few seconds. Reduced-motion users get the first photo only.
 */
const HERO_PHOTOS = [
  {
    src: "/images/fleet/full-fleet-crew-drone-shop.webp",
    alt: "The Prestige View Services fleet and crew lined up outside the shop: trucks, tractors with snowblowers and a box plow, ready for winter",
  },
  {
    src: "/images/gallery/snow-removal/tractor-snowblowing-dawn-residential.webp",
    alt: "PVS tractor throwing snow off a residential driveway at dawn, headlights on",
  },
  {
    src: "/images/fleet/tractors-snowblowers-night-snowfall-beacons.webp",
    alt: "Two PVS tractors with snowblowers staged at night in falling snow, amber beacons lit",
  },
  {
    src: "/images/gallery/snow-removal/tractor-snowblowing-sunrise-residential.webp",
    alt: "PVS tractor snow-blowing a Petawawa driveway at sunrise after an overnight storm",
  },
  {
    src: "/images/gallery/snow-removal/tractor-night-street-snowblowing.webp",
    alt: "PVS tractor snow-blowing along a Pembroke street at night during a storm",
  },
  {
    src: "/images/gallery/snow-removal/night-tractor-snowblowing-headlights.webp",
    alt: "PVS tractor snow-blowing a driveway at night under its own headlights mid-storm",
  },
  {
    src: "/images/gallery/snow-removal/tractor-cleared-driveway-bluebird-day.webp",
    alt: "Driveway cleared edge to edge by a PVS tractor on a bright winter morning",
  },
];

const ROTATE_MS = 6000;

export function Hero({
  content = DEFAULT_HERO,
  holidayChip,
}: {
  content?: HeroContent;
  /** Short greeting shown above the headline, December 1 to January 2. */
  holidayChip?: string | null;
}) {
  const ref = useRef<HTMLElement>(null);
  const prefersReducedMotion = useReducedMotion();
  const [slide, setSlide] = useState(0);

  const { scrollYProgress } = useScroll({
    target: ref,
    offset: ["start start", "end start"],
  });
  const photoY = useTransform(scrollYProgress, [0, 1], ["0%", "12%"]);
  const copyY = useTransform(scrollYProgress, [0, 1], ["0%", "-8%"]);
  const copyOpacity = useTransform(scrollYProgress, [0, 0.8], [1, 0.5]);

  useEffect(() => {
    if (prefersReducedMotion) return;
    const id = setInterval(
      () => setSlide((s) => (s + 1) % HERO_PHOTOS.length),
      ROTATE_MS
    );
    return () => clearInterval(id);
  }, [prefersReducedMotion]);

  return (
    <section ref={ref} className="relative overflow-hidden isolate">
      {/* Full-bleed rotating photos + navy overlay for text contrast */}
      <div className="pointer-events-none absolute inset-0 -z-10">
        <motion.div
          className="absolute inset-[-6%]"
          style={prefersReducedMotion ? undefined : { y: photoY }}
        >
          {HERO_PHOTOS.map((p, i) => (
            <Image
              key={p.src}
              src={p.src}
              alt={i === slide ? p.alt : ""}
              fill
              priority={i === 0}
              loading={i === 0 ? undefined : "lazy"}
              sizes="100vw"
              className="object-cover object-center transition-opacity duration-1000"
              style={{ opacity: i === slide ? 1 : 0 }}
            />
          ))}
        </motion.div>
        <div className="absolute inset-0 bg-gradient-to-r from-black/80 via-black/55 to-black/15" />
        <div className="absolute inset-x-0 bottom-0 h-32 bg-gradient-to-t from-background to-transparent" />
      </div>

      <div className="container-max relative grid items-center gap-10 pt-12 pb-16 sm:pt-20 sm:pb-24 lg:grid-cols-12 lg:gap-12 lg:pt-24 lg:pb-28">
        <motion.div
          style={
            prefersReducedMotion ? undefined : { y: copyY, opacity: copyOpacity }
          }
          className="min-w-0 max-w-3xl text-center lg:col-span-7 lg:text-left mx-auto lg:mx-0"
        >
          {holidayChip && (
            <p className="mb-4 flex justify-center lg:justify-start">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-300/40 bg-amber-300/10 px-3 py-1 text-xs font-semibold text-amber-100 backdrop-blur">
                <Sparkles className="h-3.5 w-3.5 text-amber-300" aria-hidden />
                {holidayChip}
              </span>
            </p>
          )}
          <p className="eyebrow mb-5 flex-wrap justify-center gap-y-2 text-sky-200 lg:justify-start">
            <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-sky-400/30 bg-sky-400/10 px-2 py-0.5 text-sky-300">
              <Snowflake className="h-3 w-3" />
              Snow removal
              <span className="text-sky-200/60">·</span>
              <span>Winter work</span>
            </span>
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
              <MapPin className="h-3.5 w-3.5" />
              Petawawa · Pembroke
            </span>
          </p>

          <h1 className="font-display text-[2.4rem] font-bold leading-[1.04] tracking-[-0.03em] text-balance text-white sm:text-5xl xl:text-[4rem]">
            {content.headlineTop}{" "}
            <span className="text-gradient-season">
              {content.headlineAccent}
            </span>
          </h1>

          <p className="mt-6 mx-auto lg:mx-0 max-w-xl text-base sm:text-lg text-sky-100/85 leading-relaxed text-balance">
            {content.subtext}
          </p>

          <div className="mt-9 flex flex-col sm:flex-row sm:flex-wrap gap-3 justify-center lg:justify-start">
            <motion.div whileHover={{ y: -2 }} whileTap={{ scale: 0.97 }}>
              <Link
                href="/winter-packages"
                className="group relative inline-flex h-14 w-full items-center justify-center gap-2 overflow-hidden rounded-full bg-gradient-primary px-7 text-base font-semibold text-white shadow-[0_10px_40px_-10px_rgba(59,130,246,0.7)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
              >
                <span className="absolute inset-0 -z-10 bg-[radial-gradient(120%_120%_at_0%_0%,rgba(255,255,255,0.35),transparent_50%)] opacity-0 transition-opacity duration-300 group-hover:opacity-100" />
                <Snowflake className="h-4 w-4" />
                Snow Removal Plans
                <ArrowRight className="h-4 w-4 transition-transform duration-300 group-hover:translate-x-1" />
              </Link>
            </motion.div>
            <motion.div whileHover={{ y: -2 }} whileTap={{ scale: 0.97 }}>
              <Link
                href="/winter-work"
                className="inline-flex h-14 w-full items-center justify-center gap-2 rounded-full border border-amber-300/40 bg-amber-400/10 backdrop-blur px-6 text-base font-semibold text-amber-100 hover:border-amber-300/60 hover:bg-amber-400/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
              >
                <Truck className="h-4 w-4" />
                Junk Removal &amp; Winter Work
              </Link>
            </motion.div>
            <motion.div whileHover={{ y: -2 }} whileTap={{ scale: 0.97 }}>
              <Link
                href="/live-map"
                className="inline-flex h-14 w-full items-center justify-center gap-2 rounded-full border border-emerald-300/40 bg-emerald-400/10 backdrop-blur px-6 text-base font-semibold text-emerald-100 hover:border-emerald-300/60 hover:bg-emerald-400/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
              >
                <Radio className="h-4 w-4" />
                Live Tractor Map
              </Link>
            </motion.div>
            <motion.div whileHover={{ y: -2 }} whileTap={{ scale: 0.97 }}>
              <a
                href={`tel:${formatPhone(siteConfig.phone)}`}
                className="inline-flex h-14 w-full items-center justify-center gap-2 rounded-full border border-white/25 bg-white/10 backdrop-blur px-6 text-base font-semibold text-white hover:border-white/40 hover:bg-white/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white lg:hidden"
              >
                <Phone className="h-4 w-4" />
                {siteConfig.phoneDisplay}
              </a>
            </motion.div>
          </div>

          <div className="mt-10 flex flex-wrap items-center justify-center lg:justify-start gap-x-6 gap-y-3 text-xs sm:text-sm text-sky-100/80">
            <span className="inline-flex items-center gap-1.5">
              <Star className="h-4 w-4 text-yellow-400 fill-yellow-400" />
              Top-rated on Google
            </span>
            <span className="hidden sm:inline-block h-1 w-1 rounded-full bg-sky-100/40" />
            <span className="inline-flex items-center gap-1.5">
              <Medal className="h-4 w-4 text-sky-300" />
              Military &amp; veteran discount
            </span>
            <span className="hidden sm:inline-block h-1 w-1 rounded-full bg-sky-100/40" />
            <span className="inline-flex items-center gap-1.5">
              <ShieldCheck className="h-4 w-4 text-emerald-400" />
              Fully insured
            </span>
            <span className="hidden sm:inline-block h-1 w-1 rounded-full bg-sky-100/40" />
            <span>Locally owned &amp; veteran operated</span>
          </div>

          <p className="mt-6 inline-flex flex-wrap items-center justify-center gap-x-2 gap-y-1 rounded-2xl border border-white/10 bg-black/30 px-4 py-2.5 text-xs text-sky-100/85 backdrop-blur sm:text-sm lg:justify-start">
            <Tractor className="h-4 w-4 text-sky-300" aria-hidden />
            <span><strong className="text-white">Pembroke &amp; Petawawa:</strong> tractors on every route</span>
            <span className="text-sky-100/40">|</span>
            <Link href="/live-map" className="inline-flex items-center gap-1 font-semibold text-sky-300 hover:underline">
              <Radio className="h-4 w-4" aria-hidden />
              Track them live
            </Link>
          </p>
        </motion.div>

        <div className="mx-auto w-full min-w-0 max-w-md lg:col-span-5 lg:max-w-none">
          <QuoteCtaCard id="hero-quote" tone="glass" />
        </div>
      </div>
      {/* Observed by <StickyCta> */}
      <div id="sticky-cta-sentinel" aria-hidden className="h-px w-px" />
    </section>
  );
}
