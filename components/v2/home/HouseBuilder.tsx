"use client";

import * as React from "react";
import Link from "next/link";
import { Check, Plus } from "lucide-react";
import { Button } from "@/components/ui2";
import { HOUSE_PARTS, isHousePartId, quoteHrefForParts, type HousePartId } from "@/lib/v2/house-parts";
import type { Season } from "@/lib/v2/season";
import { cn } from "@/lib/utils";
import { HouseScene } from "./HouseScene";

const STORAGE_KEY = "pvs.house";

/**
 * Tap parts of the house to build a quote request.
 *
 * - Every part is a real button with its name and a pressed state, laid over
 *   the drawing. Each is at least 48 px both ways on the smallest phone.
 * - The same choices are offered again underneath as a plain checklist, for
 *   anyone who would rather not use a picture.
 * - The running list says, in plain words, what will be asked for.
 * - No prices. "Get my quote" only opens the quote page with the choices in
 *   the address; nothing is sent from here.
 */
export function HouseBuilder({ season }: { season: Season }) {
  const [picked, setPicked] = React.useState<HousePartId[]>([]);
  const loaded = React.useRef(false);

  // Bring back what was picked before (this device only).
  React.useEffect(() => {
    try {
      const saved: unknown = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? "[]");
      if (Array.isArray(saved)) setPicked(saved.filter((v): v is HousePartId => typeof v === "string" && isHousePartId(v)));
    } catch {
      // Private browsing or a damaged save: start empty.
    }
    loaded.current = true;
  }, []);

  React.useEffect(() => {
    if (!loaded.current) return;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(picked));
    } catch {
      // Saving is a convenience; the builder works without it.
    }
  }, [picked]);

  const toggle = (id: HousePartId) =>
    setPicked((now) => (now.includes(id) ? now.filter((p) => p !== id) : HOUSE_PARTS.filter((p) => p.id === id || now.includes(p.id)).map((p) => p.id)));

  const chosen = HOUSE_PARTS.filter((p) => picked.includes(p.id));
  const count = chosen.length;

  return (
    <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)] lg:items-start lg:gap-10">
      <div className="min-w-0">
        <div className="relative mx-auto aspect-square w-full max-w-[560px] overflow-hidden rounded-2xl border border-pvs-navy-700 bg-pvs-navy-900">
          <HouseScene season={season} selected={picked} sun={false} className="absolute inset-0 h-full w-full" />
          <div role="group" aria-label="Parts of the house">
            {HOUSE_PARTS.map((part) => {
              const on = picked.includes(part.id);
              return (
                <button
                  key={part.id}
                  type="button"
                  aria-pressed={on}
                  aria-label={part.label}
                  onClick={() => toggle(part.id)}
                  style={{
                    left: `${part.box.x / 4}%`,
                    top: `${part.box.y / 4}%`,
                    width: `${part.box.w / 4}%`,
                    height: `${part.box.h / 4}%`,
                  }}
                  className="group absolute flex items-center justify-center rounded-xl focus-visible:z-10 focus-visible:outline-offset-[-2px]"
                >
                  <span
                    className={cn(
                      "flex items-center gap-0.5 rounded-full border px-1 py-1 text-[11px] font-bold leading-none transition-colors duration-pvs-feedback ease-pvs-out group-active:scale-95 sm:gap-1 sm:px-2 sm:text-xs",
                      on
                        ? "border-pvs-sun bg-pvs-sun text-pvs-navy-950"
                        : "border-pvs-navy-600 bg-pvs-navy-950/90 text-pvs-text-strong group-hover:border-pvs-sky"
                    )}
                  >
                    {on ? <Check aria-hidden className="h-4 w-4 shrink-0" strokeWidth={3} /> : <Plus aria-hidden className="h-4 w-4 shrink-0" strokeWidth={3} />}
                    <span className="whitespace-nowrap pr-1">{part.short}</span>
                  </span>
                </button>
              );
            })}
          </div>
        </div>
        <p className="mt-3 text-center text-sm text-pvs-text-muted">Tap a part of the house to add it. Tap again to take it off.</p>
      </div>

      <div className="min-w-0">
        <div className="pvs-card p-5">
          <h3 className="text-lg font-bold text-pvs-text-strong">Your list</h3>
          <div aria-live="polite">
            {count === 0 ? (
              <p className="mt-2 text-pvs-text-muted">Nothing yet. Pick what you would like done and it shows up here.</p>
            ) : (
              <ul className="mt-3 flex flex-col gap-2">
                {chosen.map((part) => (
                  <li key={part.id} className="flex items-start gap-2 text-pvs-text-body">
                    <Check aria-hidden className="mt-1 h-4 w-4 shrink-0 text-pvs-grass" strokeWidth={3} />
                    <span>{part.job(season)}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <p className="mt-4 text-sm text-pvs-text-muted">
            No prices here. We look at your property and send a written quote within one business day.
          </p>
          <Button asChild variant="secondary" size="lg" block className="mt-4 border-pvs-sun text-pvs-sun hover:bg-pvs-navy-700">
            <Link href={quoteHrefForParts(picked)} data-testid="builder-quote">
              {count === 0 ? "Get my quote" : `Get my quote for ${count} ${count === 1 ? "job" : "jobs"}`}
            </Link>
          </Button>
          {count > 0 ? (
            <button
              type="button"
              onClick={() => setPicked([])}
              className="pvs-press mt-2 inline-flex min-h-12 w-full items-center justify-center rounded-2xl text-sm font-semibold text-pvs-text-muted hover:text-pvs-text-strong"
            >
              Clear the list
            </button>
          ) : null}
        </div>

        <fieldset className="mt-6">
          <legend className="text-sm font-bold uppercase tracking-wide text-pvs-text-muted">Or tick a list instead</legend>
          <ul className="mt-2 grid grid-cols-1 gap-x-4 min-[420px]:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
            {HOUSE_PARTS.map((part) => (
              <li key={part.id}>
                <label className="flex min-h-12 cursor-pointer items-center gap-3 rounded-lg text-pvs-text-body hover:text-pvs-text-strong">
                  <input
                    type="checkbox"
                    checked={picked.includes(part.id)}
                    onChange={() => toggle(part.id)}
                    className="h-5 w-5 shrink-0 accent-[#FFC317]"
                  />
                  <span>{part.label}</span>
                </label>
              </li>
            ))}
          </ul>
        </fieldset>
      </div>
    </div>
  );
}
