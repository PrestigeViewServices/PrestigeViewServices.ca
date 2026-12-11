"use client";

import { usePathname } from "next/navigation";
import { Leaf, Snowflake } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Site-wide deep winter ambience: a sparse drift of snowflakes behind every
 * public page. Pairs with the cold body wash in app/globals.css (brand blue
 * top centre, frost top-right, indigo low-left) so the whole site reads as
 * snow season on every visit.
 *
 * Deliberately quieter than <ServiceAmbience /> (fewer, dimmer particles)
 * because it is everywhere. It sits BELOW content (-z-10), so cards and
 * photos read cleanly and the drift only shows in the dark gaps between
 * them. Pointer-events off, reduced-motion users get nothing moving, and
 * the keyframes are the CSS ones in globals.css, no per-frame JS.
 *
 * Skipped where it would fight another layer: the admin dashboard, and the
 * pages that already run their own <ServiceAmbience />.
 */
const SKIP_PREFIXES = ["/admin", "/services/", "/winter-packages"];

/** Fall cleanup pages keep their falling leaves: leaves only, no snow. */
const LEAVES_ONLY_PREFIXES = ["/fall-winter"];

// Flake sizes in px. A mix of small far-away flakes and a few larger near
// ones gives depth without adding particles.
const SIZES = [8, 12, 16, 10, 14, 9, 18] as const;

// Deterministic spread so SSR + hydrate match. Bigger flakes read as closer,
// so they are a touch brighter; small ones stay faint.
const PARTICLES = Array.from({ length: 14 }, (_, i) => {
  const size = SIZES[i % SIZES.length];
  return {
    left: ((i * 7.3 + ((i * 19) % 9)) % 100).toFixed(1),
    delay: ((i * 1.3) % 12).toFixed(2),
    duration: 15 + (i % 8),
    size,
    opacity: Number((0.07 + (size - 8) * 0.011).toFixed(3)),
    drift: ((i * 17) % 70) - 35,
    rotate: (i * 47) % 360,
  };
});

export function SeasonAmbience() {
  const pathname = usePathname() ?? "/";
  if (SKIP_PREFIXES.some((p) => pathname.startsWith(p))) return null;
  const leavesOnly = LEAVES_ONLY_PREFIXES.some((p) => pathname.startsWith(p));

  return (
    <div
      aria-hidden
      className="pointer-events-none fixed inset-0 -z-10 overflow-hidden motion-reduce:hidden"
    >
      {PARTICLES.map((p, i) => {
        const Icon = leavesOnly ? Leaf : Snowflake;
        return (
          <span
            key={i}
            className={cn(
              "absolute top-0 will-change-transform",
              leavesOnly
                ? "text-amber-400 animate-ambience-fall-tumble"
                : "text-sky-200 animate-ambience-fall"
            )}
            style={{
              left: `${p.left}%`,
              animationDelay: `${p.delay}s`,
              animationDuration: `${p.duration}s`,
              opacity: p.opacity,
              ["--p-drift" as string]: `${p.drift}px`,
              ["--p-rotate" as string]: `${p.rotate}deg`,
            }}
          >
            <Icon size={p.size} strokeWidth={1.5} />
          </span>
        );
      })}
    </div>
  );
}
