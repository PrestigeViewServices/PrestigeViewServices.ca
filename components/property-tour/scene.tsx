import * as React from "react";
import type { TourScene } from "@/lib/content/property-tour";
import type { Season } from "@/lib/v2/season";
import { cn } from "@/lib/utils";
import { JobAnimation } from "./jobs";
import { C, DRIVEWAY, GarageDoor, LAWN, Shutter, WALKWAY } from "./parts";

/**
 * The Ottawa Valley property, drawn once on a 1200 x 675 picture: the river
 * with the hills across it, white pines, a brick and siding bungalow, a cedar
 * hedge and a maple. The land carries on past every edge so the camera can
 * move and the same drawing fills a square phone picture or a wide one.
 */
const GROUND: Record<Season, string> = { winter: "#F1F6FB", spring: "#86AE5B", summer: "#6FA84B", fall: "#93A052" };
const STRIPE: Record<Season, string> = { winter: "#E3EDF6", spring: "#93BA67", summer: "#7FB85A", fall: "#A0AC5F" };
const MAPLE: Record<Season, string> = { winter: "#8A7466", spring: "#A9C26A", summer: "#4F8A43", fall: "#D9682B" };
const SHORE: Record<Season, string> = { winter: "#5E7F86", spring: "#4C7A5A", summer: "#39694A", fall: "#A8743A" };
const SKIES: Record<Season, [string, string]> = {
  winter: ["#4A6A9C", "#F3C7A6"],
  spring: ["#7DBBDD", "#E2F1F2"],
  summer: ["#5FAEDB", "#D8EEF3"],
  fall: ["#6C9FC4", "#F6DFB9"],
};
const SEASONS: Season[] = ["winter", "spring", "summer", "fall"];

/** A white pine: bare lower trunk, flat boughs pushed to one side by the wind off the river. */
function WhitePine({ x, y, k = 1, snow }: { x: number; y: number; k?: number; snow: boolean }) {
  const boughs = [
    [-34, -62, 40], [10, -78, 46], [-28, -98, 42], [14, -118, 44], [-16, -138, 34], [12, -156, 34], [-4, -176, 24], [6, -194, 15],
  ];
  return (
    <g transform={`translate(${x} ${y}) scale(${k})`}>
      <g className="ptour-sway">
        <path d="M-5 0 L-2 -200 L2 -200 L6 0 Z" fill="#5A4436" />
        {boughs.map(([bx, by, r], i) => (
          <g key={i}>
            <path d={`M${bx - r} ${by + 7} Q${bx - r * 0.4} ${by - 15} ${bx + r * 0.3} ${by - 10} Q${bx + r * 1.1} ${by - 9} ${bx + r * 1.25} ${by + 3} Q${bx + r * 0.2} ${by + 13} ${bx - r} ${by + 7} Z`} fill={i % 2 ? "#28573F" : "#1F4A36"} />
            <path className="ptour-fade" style={{ opacity: snow ? 1 : 0 }} d={`M${bx - r * 0.8} ${by + 1} Q${bx - r * 0.3} ${by - 16} ${bx + r * 0.3} ${by - 11} Q${bx + r} ${by - 10} ${bx + r * 1.15} ${by} Q${bx + r * 0.2} ${by - 3} ${bx - r * 0.8} ${by + 1} Z`} fill="#F4F8FC" />
          </g>
        ))}
      </g>
    </g>
  );
}

function PaneWindow({ x, y, w, h, bars }: { x: number; y: number; w: number; h: number; bars: number }) {
  return (
    <g>
      <rect x={x - 6} y={y - 6} width={w + 12} height={h + 12} fill={C.white} />
      <rect x={x} y={y} width={w} height={h} fill="#2F5670" />
      <path d={`M${x} ${y + h} V${y + h * 0.45} L${x + w * 0.55} ${y} H${x + w * 0.9} L${x} ${y + h} Z`} fill="#8FC3DC" opacity={0.45} />
      {Array.from({ length: bars }, (_, i) => (
        <rect key={i} x={x + ((i + 1) * w) / (bars + 1) - 2} y={y} width={4} height={h} fill={C.white} />
      ))}
      <rect x={x - 9} y={y + h + 6} width={w + 18} height={5} fill="#E7E2D8" />
    </g>
  );
}

export function PropertyScene({ scene, run, running, ambient, className }: { scene: TourScene; run: number; running: boolean; ambient: boolean; className?: string }) {
  const id = React.useId().replace(/\W/g, "");
  const { season, camera } = scene;
  const snow = season === "winter";
  const show = (on: boolean) => ({ opacity: on ? 1 : 0 });
  const clip = (name: string) => `${id}-${name}`;

  return (
    <svg viewBox="0 0 1200 675" preserveAspectRatio="xMidYMid slice" role="img" aria-label={scene.alt} className={cn("ptour-stage", className)} data-running={running} data-ambient={ambient}>
      <defs>
        {SEASONS.map((k) => (
          <linearGradient key={k} id={clip(`sky-${k}`)} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor={SKIES[k][0]} />
            <stop offset="1" stopColor={SKIES[k][1]} />
          </linearGradient>
        ))}
        <clipPath id={clip("driveway")}><path d={DRIVEWAY} /></clipPath>
        <clipPath id={clip("walkway")}><path d={WALKWAY} /></clipPath>
        <clipPath id={clip("lawn")}><path d={LAWN} /></clipPath>
        <clipPath id={clip("window")}><rect x={436} y={334} width={122} height={80} /></clipPath>
        {/* The siding without the door, the small window and the flag. */}
        <clipPath id={clip("siding")}><path clipRule="evenodd" d="M602 310 H800 V462 H602 Z M611 349 V462 H665 V349 Z M702 330 V405 H776 V330 Z M684 358 L708 328 L702 345 V357 Z" /></clipPath>
        <clipPath id={clip("garage")}><rect x={824} y={364} width={138} height={106} /></clipPath>
        <pattern id={clip("brick")} width="24" height="16" patternUnits="userSpaceOnUse">
          <rect width="24" height="16" fill="#A9583D" />
          <path d="M0 .5 H24 M0 8.5 H24 M6 0 V8 M18 8 V16" stroke="#C07B5F" strokeWidth="1.2" />
        </pattern>
      </defs>

      <g className="ptour-camera" style={{ transform: `translate(600px, 337.5px) scale(${camera.zoom}) translate(${-camera.x}px, ${-camera.y}px)` }}>
        {/* Sky */}
        {SEASONS.map((k) => (
          <rect key={k} className="ptour-fade" style={show(k === season)} x={-600} y={-300} width={2400} height={640} fill={`url(#${clip(`sky-${k}`)})`} />
        ))}
        <circle cx={985} cy={snow ? 236 : 96} r={34} fill={snow ? "#FFE3B8" : "#FFF1C4"} />
        <g className="ptour-cloud" fill={C.white} opacity={snow ? 0.35 : 0.8}>
          <path d="M150 120 q14 -30 46 -22 q20 -30 54 -10 q36 -4 34 32 Z" />
          <path d="M520 78 q10 -20 34 -14 q18 -20 42 -4 q26 0 24 18 Z" />
          <path d="M1130 150 q14 -26 42 -18 q20 -24 48 -6 q30 0 28 24 Z" />
        </g>

        {/* The hills across the river, the river, and our shore. */}
        <path d="M-600 330 V262 Q-420 214 -250 246 T60 226 Q190 176 330 222 T620 232 Q780 188 930 216 T1240 222 Q1450 190 1800 256 V330 Z" fill={snow ? "#8EA3C2" : "#6E98A6"} className="ptour-tint" />
        <path d="M-600 332 V290 Q-380 256 -190 284 T210 268 Q400 246 560 278 T900 266 Q1080 250 1240 276 T1800 280 V332 Z" fill={snow ? "#6C86A6" : season === "fall" ? "#9A7B4F" : "#4B7D74"} className="ptour-tint" />
        <rect x={-600} y={322} width={2400} height={48} fill={snow ? "#C9DCEB" : "#3E86AC"} className="ptour-tint" />
        <g className="ptour-river" stroke={snow ? "#EEF5FA" : "#8CC1DA"} strokeWidth={2.4} strokeLinecap="round">
          <path d="M-60 336 h70 M60 350 h110 M250 338 h60 M-260 346 h90 M1010 340 h80 M1130 352 h100 M1290 338 h70 M20 360 h46" />
        </g>
        {/* A canoe pulled up at the shore. */}
        <g transform="translate(20 366)" style={show(!snow)} className="ptour-fade">
          <path d="M-34 -6 Q-28 6 -16 6 H34 Q46 6 52 -6 Q10 2 -34 -6 Z" fill="#B8372B" />
          <path d="M-26 -3 Q10 3 44 -3" stroke="#E9C99A" strokeWidth={2} fill="none" />
        </g>
        <path d="M-600 372 Q-200 360 60 372 T600 366 T1240 370 T1800 366 V400 H-600 Z" fill={SHORE[season]} className="ptour-tint" />
        {[[-150, 392, 0.9], [-60, 386, 1.15], [48, 392, 1.0], [330, 380, 0.72], [1052, 384, 1.0], [1120, 392, 1.25], [1215, 388, 0.95], [1300, 394, 1.2]].map(([x, y, k]) => (
          <WhitePine key={x} x={x} y={y} k={k} snow={snow} />
        ))}

        {/* The land */}
        <path d="M-600 384 Q0 374 600 382 T1800 382 V1100 H-600 Z" fill={GROUND[season]} className="ptour-tint" />

        {/* Maple behind the hedge */}
        <g transform="translate(196 420)">
          <path d="M-8 0 L-5 -76 L-34 -112 M-4 -70 L26 -116 M-3 -60 L0 -128" stroke="#6B5141" strokeWidth={9} strokeLinecap="round" fill="none" />
          <g className={cn("ptour-fade")} style={{ opacity: snow ? 0 : season === "spring" ? 0.85 : 1 }}>
            <g className="ptour-sway">
              <path d="M-62 -84 Q-84 -128 -46 -150 Q-38 -196 4 -190 Q50 -200 56 -154 Q88 -132 64 -92 Q34 -64 0 -76 Q-36 -62 -62 -84 Z" fill={MAPLE[season]} className="ptour-tint" />
              <path d="M-40 -110 Q-30 -160 6 -168 Q-6 -130 -40 -110 Z M12 -96 Q48 -108 48 -140 Q20 -132 12 -96 Z" fill={C.white} opacity={0.16} />
            </g>
          </g>
        </g>

        {/* Driveway, walkway, lawn stripes */}
        <path d={DRIVEWAY} fill={snow ? "#6B7480" : "#7E8288"} className="ptour-tint" />
        <path d={WALKWAY} fill={snow ? "#9AA5B1" : "#C9BFAE"} className="ptour-tint" />
        <g clipPath={`url(#${clip("walkway")})`} stroke={snow ? "#8793A0" : "#B2A793"} strokeWidth={2} fill="none">
          <path d="M540 504 H720 M540 532 H720 M540 564 H720 M540 602 H720 M540 646 H720 M540 700 H720 M634 480 V504 M622 504 V532 M648 532 V564 M620 564 V602 M652 602 V646 M614 646 V700" />
        </g>
        <g clipPath={`url(#${clip("lawn")})`} fill={STRIPE[season]} className="ptour-tint">
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <path key={i} d={`M${58 + i * 100} 490 h50 l-26 260 h-62 Z`} />
          ))}
        </g>
        <g className="ptour-fade" style={show(snow)} fill="#D6E3EF">
          <path d="M820 470 Q806 560 776 680 L752 900 H800 L800 680 Q820 560 828 470 Z" />
          <path d="M958 470 Q984 540 1024 680 L1096 900 H1140 L1050 670 Q1000 540 968 470 Z" />
        </g>

        {/* Deck */}
        <g>
          <path d="M268 396 H380 V401 H268 Z M268 401 v40 M288 401 v40 M308 401 v40 M328 401 v40 M348 401 v40 M368 401 v40" stroke={C.white} strokeWidth={4} fill={C.white} />
          <path d="M262 440 H384 V464 H244 Z" fill="#A9713F" />
          <path d="M256 448 H384 M250 456 H384" stroke="#8D5B31" strokeWidth={1.5} />
          <rect x={244} y={464} width={140} height={18} fill="#8D5B31" />
          <path className="ptour-fade" style={show(snow)} d="M262 440 H384 V452 Q320 446 254 452 Z M266 392 H380 V398 H266 Z" fill="#F4F8FC" />
        </g>

        {/* Garage */}
        <rect x={796} y={330} width={190} height={142} fill="#D8CDB9" />
        <path d="M796 346 H986 M796 360 H986 M970 374 H986 M970 388 H986 M970 402 H986 M970 416 H986 M970 430 H986 M970 444 H986 M970 458 H986" stroke="#C4B8A2" strokeWidth={1.5} />
        <path d="M790 336 L838 262 H948 L1002 336 Z" fill="#454B58" />
        <rect x={786} y={332} width={220} height={7} fill={C.white} />
        <rect x={816} y={356} width={154} height={114} fill={C.white} />
        <rect x={824} y={364} width={138} height={106} fill="#2A2F3A" />
        {scene.id !== "cleanout" ? <GarageDoor /> : null}

        {/* House */}
        <rect x={694} y={164} width={32} height={60} fill="#8F4832" />
        <rect x={689} y={160} width={42} height={8} fill="#6D3626" />
        <rect x={380} y={300} width={222} height={172} fill={`url(#${clip("brick")})`} />
        <rect x={602} y={300} width={198} height={172} fill="#E2D8C6" />
        <path d="M602 322 H800 M602 336 H800 M602 350 H800 M602 364 H800 M602 378 H800 M602 392 H800 M602 406 H800 M602 420 H800 M602 434 H800 M602 448 H800" stroke="#CEC2AC" strokeWidth={1.6} />
        <rect x={378} y={461} width={424} height={13} fill="#A8A39A" />
        <path d="M352 306 L422 200 H764 L830 306 Z" fill="#4C5361" />
        <path d="M402 230 H783 M384 257 H800 M366 284 H816" stroke="#5C6473" strokeWidth={2} />
        <g className="ptour-fade" style={show(snow)} fill="#F4F8FC">
          <path d="M354 303 L424 197 H762 L828 303 Q800 292 770 300 T690 296 T600 301 T510 295 T430 301 T354 303 Z" />
          <path d="M800 332 L842 260 H946 L998 332 Q960 322 920 330 T800 332 Z" />
          <rect x={687} y={154} width={46} height={9} rx={4} />
        </g>
        <rect x={378} y={306} width={426} height={7} fill="#CFC8BA" />
        <rect x={346} y={300} width={490} height={9} rx={2} fill={C.white} />
        <path d="M806 309 V456 L816 466" stroke={C.white} strokeWidth={8} fill="none" strokeLinejoin="round" />

        <PaneWindow x={436} y={334} w={122} h={80} bars={2} />
        <Shutter x={410} y={328} h={92} />
        {scene.id !== "touchups" ? <Shutter x={567} y={328} h={92} /> : null}
        <PaneWindow x={708} y={336} w={62} h={58} bars={1} />

        {/* Door, flag, step */}
        <rect x={612} y={350} width={52} height={116} fill={C.white} />
        <rect x={617} y={355} width={42} height={111} fill="#1F4E79" />
        <rect x={625} y={364} width={26} height={34} rx={13} fill="#9CC9DE" />
        <circle cx={652} cy={416} r={3} fill={C.sun} />
        <rect x={600} y={466} width={76} height={15} fill="#B9B3A8" />
        <g transform="translate(686 356)">
          <path d="M0 0 L22 -26" stroke="#8B8F96" strokeWidth={3} />
          <path d="M22 -26 L48 -20 L38 4 L12 -2 Z" fill={C.white} />
          <path d="M22 -26 L29 -24.4 L19 -0.4 L12 -2 Z M41 -21.6 L48 -20 L38 4 L31 2.4 Z" fill="#D52B1E" />
          <path d="M30 -17 l1.5 3 l3 -1 l-1 3 l2 2 l-4 1 l-1 3 l-1.5 -3.4 l-3.4 .4 l1.4 -2.8 l-1.8 -2.4 l3.3 .2 Z" fill="#D52B1E" />
        </g>

        {/* Garden bed */}
        <path d="M400 474 H596 Q600 494 560 495 H424 Q392 494 400 474 Z" fill={snow ? "#EDF3F9" : "#5B3D2B"} className="ptour-tint" />
        {scene.id !== "landscaping" ? (
          <g>
            {[420, 474, 528, 572].map((x, i) => (
              <g key={x}>
                <ellipse cx={x} cy={471} rx={i % 2 ? 17 : 22} ry={i % 2 ? 14 : 18} fill={i % 2 ? "#6B8F4E" : "#2F6644"} />
                <ellipse className="ptour-fade" style={show(snow)} cx={x} cy={461} rx={i % 2 ? 14 : 18} ry={7} fill="#F4F8FC" />
              </g>
            ))}
          </g>
        ) : null}

        {/* Cedar hedge */}
        <g>
          <path d="M54 494 V412 Q54 404 62 404 H242 Q250 404 250 412 V494 Z" fill="#2F6A3F" />
          <path d="M66 412 v78 M84 408 v84 M102 412 v78 M120 408 v84 M138 412 v78 M156 408 v84 M174 412 v78 M192 408 v84 M210 412 v78 M228 408 v84" stroke="#3F8050" strokeWidth={5} strokeLinecap="round" strokeDasharray="14 9" />
          <path className="ptour-fade" style={show(snow)} d="M52 412 Q54 398 70 398 H236 Q252 398 252 412 Q220 404 190 411 T120 409 T52 412 Z" fill="#F4F8FC" />
        </g>

        {/* The job. A new key starts it from the beginning. */}
        <JobAnimation key={`${scene.id}-${run}`} id={scene.id} clip={(name) => `url(#${clip(name)})`} />

        <g className="ptour-fade" style={show(snow)} fill={C.white}>
          {Array.from({ length: 34 }, (_, i) => (
            <circle key={i} className="ptour-flake" style={{ "--w": `${-((i * 1.7) % 9)}s` } as React.CSSProperties} cx={(i * 197) % 1500 - 150} cy={0} r={1.8 + (i % 3)} opacity={0.85} />
          ))}
        </g>
      </g>
    </svg>
  );
}
