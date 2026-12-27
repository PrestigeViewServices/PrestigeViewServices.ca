"use client";

import { cn } from "@/lib/utils";
import type { RevealVariant } from "@/lib/photos/reveal";
import { RevealFrame } from "./BeforeAfter";
import { TEXT_MUTED, TEXT_STRONG } from "./ui";

const DEMOS: readonly { variant: RevealVariant; name: string; note: string }[] = [
  { variant: "squeegee", name: "Squeegee", note: "Windows. A slanted blade pulled left to right." },
  { variant: "water", name: "Water sweep", note: "House washing. A rippled edge running down the wall." },
  { variant: "snow", name: "Snow clear", note: "Driveways. A plow edge pushed up the drive. No real pair yet, so this one is not on any public page." },
  { variant: "slider", name: "Slider", note: "The plain drag slider every reveal falls back to." },
];

function Panel({ word, tone }: { word: string; tone: "before" | "after" }) {
  return (
    <div
      className={cn(
        "absolute inset-0 grid place-items-center px-4 text-center",
        tone === "before"
          ? "bg-[var(--pvs-navy-700,#1E2A44)] text-[color:var(--pvs-text-body,#E6EDF7)]"
          : "bg-[var(--pvs-sky-deep,#0B84D6)] text-[color:var(--pvs-white,#FFFFFF)]"
      )}
    >
      <span className="text-sm font-semibold uppercase tracking-wide sm:text-base">
        Placeholder panel
        <br />
        {word}
        <br />
        not a photo
      </span>
    </div>
  );
}

/**
 * The reveals on plain colour panels, for the kit page (/v2/kit). The
 * panels are labelled as placeholders on purpose: a reveal only goes on a
 * public page with a real before and after of the same spot.
 */
export function RevealKitDemo({ className }: { className?: string }) {
  return (
    <div className={cn("grid grid-cols-1 gap-8 sm:grid-cols-2", className)} data-reveal-demo="">
      {DEMOS.map((demo) => (
        <div key={demo.variant} className="min-w-0">
          <h3 className={cn("text-lg font-semibold", TEXT_STRONG)}>{demo.name}</h3>
          <p className={cn("mb-3 mt-1 text-sm", TEXT_MUTED)}>{demo.note}</p>
          <RevealFrame
            variant={demo.variant}
            aspectRatio={4 / 3}
            label={`${demo.name} demo on placeholder panels`}
            before={<Panel word="Before" tone="before" />}
            after={<Panel word="After" tone="after" />}
          />
        </div>
      ))}
    </div>
  );
}
