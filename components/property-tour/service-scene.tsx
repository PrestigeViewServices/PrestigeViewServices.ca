"use client";

import * as React from "react";
import { Pause, Play } from "lucide-react";
import { useHydratedReducedMotion } from "@/components/ui/use-hydrated-reduced-motion";
import { TOUR_SCENES, type TourSceneId } from "@/lib/content/property-tour";
import { cn } from "@/lib/utils";
import { PropertyScene } from "./scene";

const LOOP_MS = 7500;

/**
 * One service from the home page tour, acted out by itself. Used on service
 * pages that have no photo of their own yet, so nothing borrowed stands in
 * for it. Plays only while on screen, can be paused, and shows the finished
 * job when the visitor asks for less motion.
 */
export function ServiceScene({ id, className }: { id: TourSceneId; className?: string }) {
  const scene = TOUR_SCENES.find((s) => s.id === id)!;
  const [playing, setPlaying] = React.useState(true);
  const [inView, setInView] = React.useState(false);
  const [run, setRun] = React.useState(0);
  const reduced = useHydratedReducedMotion();
  const box = React.useRef<HTMLDivElement>(null);
  const running = playing && inView;

  React.useEffect(() => {
    const el = box.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([entry]) => setInView(entry.isIntersecting), { threshold: 0.3 });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  React.useEffect(() => {
    if (!running || reduced) return;
    const timer = window.setTimeout(() => setRun((n) => n + 1), LOOP_MS);
    return () => window.clearTimeout(timer);
  }, [running, reduced, run]);

  return (
    <div ref={box} className={cn("relative overflow-hidden bg-[#8CC4DF]", className)}>
      <PropertyScene scene={scene} run={run} running={running} ambient={running && !reduced} className="absolute inset-0 h-full w-full" />
      {!reduced ? (
        <button
          type="button"
          onClick={() => setPlaying((on) => !on)}
          aria-label={playing ? "Pause animation" : "Play animation"}
          className="absolute right-3 top-3 grid h-12 w-12 place-items-center rounded-full bg-[#0A0E17]/80 text-white hover:bg-[#0A0E17] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
        >
          {playing ? <Pause aria-hidden className="h-4 w-4" /> : <Play aria-hidden className="h-4 w-4" />}
        </button>
      ) : null}
    </div>
  );
}
