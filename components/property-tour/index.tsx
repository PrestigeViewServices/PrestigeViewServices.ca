"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowRight, Pause, Play } from "lucide-react";
import { useHydratedReducedMotion } from "@/components/ui/use-hydrated-reduced-motion";
import { TOUR_GROUPS, TOUR_SCENES, firstSceneIndex, tourQuoteHref, type TourGroupId } from "@/lib/content/property-tour";
import { cn } from "@/lib/utils";
import type { Season } from "@/lib/v2/season";
import { PropertyScene } from "./scene";

const SCENE_MS = 6500;

/**
 * "See what we do": one property, every service acted out on it.
 *
 * Plays by itself only while it is on screen, and can be paused. Picking a
 * service stops the tour there, so the page never moves on while someone is
 * reading. With "reduce motion" on, nothing plays: each pick shows the
 * finished job.
 */
export function PropertyTour({ season }: { season: Season }) {
  const [index, setIndex] = React.useState(() => firstSceneIndex(season));
  const [group, setGroup] = React.useState<TourGroupId>(TOUR_SCENES[index].group);
  const [playing, setPlaying] = React.useState(true);
  const [frozen, setFrozen] = React.useState(false);
  const [inView, setInView] = React.useState(false);
  const [run, setRun] = React.useState(0);
  const reduced = useHydratedReducedMotion();
  const box = React.useRef<HTMLDivElement>(null);

  const scene = TOUR_SCENES[index];
  const touring = playing && !reduced;

  React.useEffect(() => {
    const el = box.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([entry]) => setInView(entry.isIntersecting), { threshold: 0.35 });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  React.useEffect(() => {
    if (!touring || !inView) return;
    const id = window.setTimeout(() => {
      const next = (index + 1) % TOUR_SCENES.length;
      setIndex(next);
      setGroup(TOUR_SCENES[next].group);
      setRun((n) => n + 1);
    }, SCENE_MS);
    return () => window.clearTimeout(id);
  }, [touring, inView, index, run]);

  const pick = (i: number) => {
    setIndex(i);
    setGroup(TOUR_SCENES[i].group);
    setPlaying(false);
    setFrozen(false);
    setRun((n) => n + 1);
  };

  const toggle = () => {
    if (playing) {
      setPlaying(false);
      setFrozen(true);
    } else {
      setPlaying(true);
      setFrozen(false);
      setRun((n) => n + 1);
    }
  };

  const running = inView && !frozen;

  return (
    <section className="container-max py-16 sm:py-20" aria-labelledby="property-tour-heading">
      <div className="max-w-2xl">
        <h2 id="property-tour-heading" className="heading-section text-balance">
          One Valley property. Everything we can do for it.
        </h2>
        <p className="mt-4 text-base leading-relaxed text-muted-foreground sm:text-lg">
          Watch the crew work through the seasons, or pick a job to see it done.
        </p>
      </div>

      <div ref={box} className="relative mt-8 overflow-hidden rounded-2xl border border-surface-border bg-[#8CC4DF]">
        <PropertyScene key="scene" scene={scene} run={run} running={running} ambient={touring} className="block aspect-square w-full sm:aspect-[16/9] lg:aspect-[2/1]" />
        {!reduced ? (
          <button
            type="button"
            onClick={toggle}
            aria-label={playing ? "Pause" : "Play tour"}
            className="absolute right-3 top-3 inline-flex h-12 min-w-12 items-center justify-center gap-2 rounded-full bg-[#0A0E17]/80 sm:px-4 text-sm font-semibold text-white hover:bg-[#0A0E17] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          >
            {playing ? <Pause aria-hidden className="h-4 w-4" /> : <Play aria-hidden className="h-4 w-4" />}
            <span className="hidden sm:inline">{playing ? "Pause" : "Play tour"}</span>
          </button>
        ) : null}
      </div>

      <div className="mt-5 grid gap-4 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center lg:gap-10">
        <div className="min-h-[7.5rem] sm:min-h-[5.5rem]" aria-live={playing ? "off" : "polite"} data-testid="tour-caption">
          <h3 className="font-display text-2xl font-bold tracking-tight">{scene.label}</h3>
          <p className="mt-1.5 max-w-2xl leading-relaxed text-muted-foreground">{scene.text}</p>
        </div>
        <div className="flex flex-col gap-3 sm:flex-row">
          <Link
            href={tourQuoteHref(scene)}
            className="inline-flex h-12 items-center justify-center gap-2 rounded-full bg-[#2563EB] px-6 font-semibold text-white transition-colors hover:bg-[#1D4ED8] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          >
            Get my free quote
            <ArrowRight aria-hidden className="h-4 w-4" />
          </Link>
          {scene.href ? (
            <Link
              href={scene.href}
              className="inline-flex h-12 items-center justify-center rounded-full border border-white/25 px-6 font-semibold transition-colors hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
            >
              See this service
            </Link>
          ) : null}
        </div>
      </div>

      {/* Phones show one group at a time; wide screens show all of them. */}
      <div role="group" aria-label="Kinds of work" className="mt-6 grid grid-cols-2 gap-2 sm:grid-cols-4 lg:hidden">
        {TOUR_GROUPS.map((g) => (
          <button
            key={g.id}
            type="button"
            aria-pressed={group === g.id}
            onClick={() => {
              setGroup(g.id);
              setPlaying(false);
            }}
            className={cn(
              "min-h-12 rounded-lg px-2 text-sm font-semibold transition-colors",
              group === g.id ? "bg-white text-[#0A0E17]" : "bg-white/5 text-foreground hover:bg-white/10"
            )}
          >
            {g.label}
          </button>
        ))}
      </div>

      <div className="mt-4 grid gap-x-8 lg:mt-8 lg:grid-cols-4">
        {TOUR_GROUPS.map((g) => (
          <div key={g.id} className={cn("min-w-0 lg:block", group === g.id ? "block" : "hidden")}>
            <h3 className="hidden border-b border-white/15 pb-3 font-display text-lg font-bold lg:block">{g.label}</h3>
            <ul className="grid grid-cols-2 gap-x-3 lg:mt-2 lg:grid-cols-1">
              {TOUR_SCENES.map((item, i) =>
                item.group === g.id ? (
                  <li key={item.id} className="min-w-0">
                    <button
                      type="button"
                      aria-pressed={i === index}
                      data-scene={item.id}
                      onClick={() => pick(i)}
                      className={cn(
                        "relative flex min-h-12 w-full items-center text-left text-[0.95rem] leading-snug transition-colors lg:min-h-11",
                        i === index ? "font-semibold text-white" : "text-muted-foreground hover:text-white"
                      )}
                    >
                      {item.label}
                      {i === index ? (
                        <span
                          key={run}
                          aria-hidden
                          data-running={running}
                          className={cn("absolute inset-x-0 bottom-0 h-0.5 bg-[#FFC317]", touring && "ptour-progress")}
                        />
                      ) : null}
                    </button>
                  </li>
                ) : null
              )}
            </ul>
          </div>
        ))}
      </div>
    </section>
  );
}
