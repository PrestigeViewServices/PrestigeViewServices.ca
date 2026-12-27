"use client";

import * as React from "react";
import { isSnowingNow } from "@/lib/v2/season";

/**
 * Falling snow over the home scene, ONLY while the site's own weather feed
 * (/api/site/weather, the same one the weather widget reads) says it is
 * snowing right now in Petawawa or Pembroke.
 *
 * - It is asked for after the page has loaded, so it never slows the page.
 * - It sits on top of the scene (and under the words) without taking any room, so nothing moves.
 *   The z-index is needed: the scene is a flex item with an order, which would otherwise paint over it.
 * - With "reduce motion" switched on, no flakes are drawn at all.
 * - `force` is for the owner's preview only (the page decides who may use it).
 */
const FLAKES = Array.from({ length: 36 }, (_, i) => ({
  left: (i * 37) % 100,
  size: 3 + (i % 4),
  duration: 7 + (i % 6),
  delay: -((i * 13) % 11),
  drift: i % 2 ? 18 : -14,
}));

export function SnowFall({ force = false }: { force?: boolean }) {
  const [snowing, setSnowing] = React.useState(force);

  React.useEffect(() => {
    if (force) return;
    const controller = new AbortController();
    const ask = () => {
      fetch("/api/site/weather", { signal: controller.signal })
        .then((res) => (res.ok ? res.json() : null))
        .then((report) => setSnowing(isSnowingNow(report)))
        .catch(() => undefined);
    };
    // Wait for a quiet moment: the snow is decoration and must not compete with the page.
    const idle = typeof window.requestIdleCallback === "function" ? window.requestIdleCallback(ask, { timeout: 4000 }) : window.setTimeout(ask, 1500);
    return () => {
      controller.abort();
      if (typeof window.cancelIdleCallback === "function") window.cancelIdleCallback(idle as number);
      else window.clearTimeout(idle as number);
    };
  }, [force]);

  if (!snowing) return null;
  return (
    <div aria-hidden className="pvs-v2-snow pointer-events-none absolute inset-0 z-[1] overflow-hidden" data-snow="on">
      <style>{`
        @keyframes pvs-v2-snowfall {
          from { transform: translate3d(0, -12%, 0); }
          to { transform: translate3d(var(--pvs-snow-drift, 0px), 112vh, 0); }
        }
        [data-ui="v2"] .pvs-v2-snow > span {
          position: absolute;
          top: -12px;
          border-radius: 9999px;
          background: #ffffff;
          opacity: 0.85;
          animation: pvs-v2-snowfall linear infinite;
          will-change: transform;
        }
        @media (prefers-reduced-motion: reduce) {
          [data-ui="v2"] .pvs-v2-snow { display: none; }
        }
      `}</style>
      {FLAKES.map((f, i) => (
        <span
          key={i}
          style={
            {
              left: `${f.left}%`,
              width: f.size,
              height: f.size,
              animationDuration: `${f.duration}s`,
              animationDelay: `${f.delay}s`,
              "--pvs-snow-drift": `${f.drift}px`,
            } as React.CSSProperties
          }
        />
      ))}
    </div>
  );
}
