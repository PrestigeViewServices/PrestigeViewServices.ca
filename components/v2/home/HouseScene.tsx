import type { HousePartId } from "@/lib/v2/house-parts";
import type { Season } from "@/lib/v2/season";

/**
 * The PVS house, drawn in the logo's colours. One drawing, used twice:
 * as the home page scene (it follows the season) and as the picture behind
 * the house builder (chosen parts light up).
 *
 * The drawing lives on a 400 x 400 square. Sky, hills and trees carry on far
 * past both sides, so the same drawing fills a wide banner or a square
 * without stretching. It has a fixed viewBox and its box is sized by CSS, so
 * it never moves the page when it loads. Plain SVG, no script.
 */

// Brand colours (tokens/pvs-tokens.json). SVG fills cannot read Tailwind classes cleanly, so they are named here once.
const C = {
  navy950: "#070B14",
  navy900: "#0D1424",
  navy800: "#121B2F",
  navy700: "#1E2A44",
  navy600: "#33456B",
  sun: "#FFC317",
  sunSoft: "#FFD860",
  sunDeep: "#D99E00",
  sky: "#38B6FF",
  skySoft: "#8AD4FF",
  skyDeep: "#0B84D6",
  grass: "#00BF63",
  grassSoft: "#5EE0A0",
  grassDeep: "#008A47",
  white: "#FFFFFF",
  snowShade: "#D6ECFB",
  stone: "#A9B6CB",
} as const;

type Look = {
  ground: string;
  groundShade: string;
  hill: string;
  tree: string;
  treeAlt: string;
  roof: string;
  walk: string;
  drive: string;
  snow: boolean;
};

const LOOKS: Record<Season, Look> = {
  winter: { ground: C.white, groundShade: C.snowShade, hill: C.snowShade, tree: C.grassDeep, treeAlt: C.grassDeep, roof: C.white, walk: C.navy600, drive: C.navy700, snow: true },
  spring: { ground: C.grass, groundShade: C.grassSoft, hill: C.grassDeep, tree: C.grassDeep, treeAlt: C.grassSoft, roof: C.navy600, walk: C.stone, drive: C.navy600, snow: false },
  summer: { ground: C.grass, groundShade: C.grassSoft, hill: C.grassDeep, tree: C.grassDeep, treeAlt: C.grassDeep, roof: C.navy600, walk: C.stone, drive: C.navy600, snow: false },
  fall: { ground: C.grassDeep, groundShade: C.grass, hill: C.sunDeep, tree: C.sunDeep, treeAlt: C.sun, roof: C.navy600, walk: C.stone, drive: C.navy600, snow: false },
};

function Pine({ x, y, s = 1, fill, snow }: { x: number; y: number; s?: number; fill: string; snow: boolean }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`}>
      <rect x={-3} y={-8} width={6} height={10} fill={C.navy600} />
      <path d="M0 -78 L18 -46 H9 L24 -22 H12 L30 -6 H-30 L-12 -22 H-24 L-9 -46 H-18 Z" fill={fill} />
      {snow ? <path d="M0 -78 L9 -62 L3 -65 L0 -58 L-4 -65 L-9 -62 Z M-9 -46 L-15 -36 L-6 -40 L0 -34 L7 -40 L15 -36 L9 -46 Z" fill={C.white} /> : null}
    </g>
  );
}

function Bush({ x, y, w, fill, snow }: { x: number; y: number; w: number; fill: string; snow: boolean }) {
  return (
    <g>
      <rect x={x} y={y} width={w} height={30} rx={13} fill={fill} />
      {snow ? <path d={`M${x + 5} ${y + 9} Q${x + w / 2} ${y - 9} ${x + w - 5} ${y + 9} Q${x + w / 2} ${y + 3} ${x + 5} ${y + 9} Z`} fill={C.white} /> : null}
    </g>
  );
}

const LIGHT_COLOURS = [C.sun, C.sky, C.grass, C.white];

/** Bulbs along the ridge and down both roof edges. */
function lightPoints(): { x: number; y: number }[] {
  const pts: { x: number; y: number }[] = [];
  for (let i = 0; i <= 12; i++) pts.push({ x: 50 + i * 20, y: 45 });
  for (let i = 1; i <= 4; i++) {
    pts.push({ x: 50 - i * 7.6, y: 45 + i * 17.4 });
    pts.push({ x: 290 + i * 7.6, y: 45 + i * 17.4 });
  }
  return pts;
}

/** The outline that lights up when a part is chosen. Drawn on top of everything. */
const OUTLINES: Record<HousePartId, string> = {
  lights: "M50 45 H290",
  gutters: "M8 132 H332",
  windows: "M50 180 H98 V236 H50 Z M102 180 H150 V236 H102 Z",
  siding: "M236 150 H306 V276 H236 Z",
  deck: "M318 238 H412 V296 H318 Z",
  hedges: "M38 254 H152 V288 H38 Z",
  walkway: "M166 280 H224 V298 L234 400 H158 L170 298 H166 Z",
  lawn: "M-40 318 H152 V400 H-40 Z",
  driveway: "M300 318 H392 L420 400 H240 Z",
};

export type HouseSceneProps = {
  season: Season;
  /** Parts to light up (the house builder). */
  selected?: readonly HousePartId[];
  /** String lights along the roof. */
  lightsOn?: boolean;
  /** A PVS tractor on the driveway. */
  tractor?: boolean;
  /** The logo's sun behind the hill. Off for the square house-builder picture, where only a sliver would show. */
  sun?: boolean;
  /** Where the house sits when the box is wider than it is tall. */
  align?: "right" | "center";
  /** Read out by screen readers. Leave out when the scene is decoration next to text that says the same. */
  label?: string;
  className?: string;
};

export function HouseScene({ season, selected = [], lightsOn = false, tractor = false, sun = true, align = "center", label, className }: HouseSceneProps) {
  const look = LOOKS[season];
  const on = (id: HousePartId) => selected.includes(id);
  const showLights = lightsOn || on("lights");
  return (
    <svg
      viewBox="0 0 400 400"
      preserveAspectRatio={align === "right" ? "xMaxYMax meet" : "xMidYMax meet"}
      className={className}
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      focusable="false"
    >
      {/* Sky: the logo's sun and rays, low behind the hill. */}
      <rect x={-2400} y={-400} width={4800} height={800} fill={C.navy900} />
      {sun ? (
        <g transform="translate(-130 268)">
          {[-80, -60, -40, -20, 0, 20, 40, 60, 80].map((deg, i) => (
            <rect key={deg} x={-4} y={i % 2 ? -150 : -138} width={8} height={i % 2 ? 44 : 32} rx={4} fill={i % 2 ? C.sky : C.sun} transform={`rotate(${deg})`} />
          ))}
          <circle r={84} fill={C.sun} />
        </g>
      ) : null}
      {/* A few stars, far from the text side. */}
      {[[330, 30], [372, 84], [20, 22], [448, 46], [520, 110], [-60, 60]].map(([x, y]) => (
        <circle key={`${x}-${y}`} cx={x} cy={y} r={1.6} fill={C.skySoft} />
      ))}

      {/* Far hill and tree line. */}
      <path d="M-2400 300 C-1200 236 -420 214 60 258 S 900 236 2400 286 V400 H-2400 Z" fill={look.hill} />
      {[-560, -470, -360, -300, -250, 388, 452, 520, 610, 700].map((x, i) => (
        <Pine key={x} x={x} y={i % 2 ? 268 : 276} s={i % 3 ? 0.8 : 1.05} fill={i % 2 ? look.tree : look.treeAlt} snow={look.snow} />
      ))}

      {/* Ground. */}
      <rect x={-2400} y={280} width={4800} height={140} fill={look.ground} />
      <path d="M-2400 280 H2400 V288 C900 300 -700 296 -2400 290 Z" fill={look.groundShade} opacity={0.7} />
      {!look.snow ? (
        // Mow stripes on the lawn.
        <g fill={look.groundShade} opacity={0.35}>
          {[0, 1, 2, 3].map((i) => (
            <path key={i} d={`M${-36 + i * 48} 318 h24 l-14 82 h-24 Z`} />
          ))}
        </g>
      ) : null}

      {/* Deck beside the house. */}
      <g>
        <rect x={318} y={238} width={94} height={12} fill={C.sunDeep} />
        <rect x={318} y={250} width={94} height={46} fill={C.navy600} />
        {[324, 346, 368, 390, 406].map((x) => (
          <rect key={x} x={x} y={212} width={4} height={28} fill={C.white} />
        ))}
        <rect x={318} y={210} width={94} height={5} rx={2} fill={C.white} />
        {[330, 352, 374, 396].map((x) => (
          <rect key={x} x={x} y={250} width={3} height={46} fill={C.navy700} />
        ))}
        {look.snow ? <rect x={318} y={234} width={94} height={5} rx={2} fill={C.white} /> : null}
      </g>

      {/* House. */}
      <rect x={30} y={130} width={280} height={150} fill={C.navy700} />
      <g stroke={C.navy600} strokeWidth={1.5}>
        {[150, 168, 186, 204, 222, 240, 258].map((y) => (
          <path key={y} d={`M30 ${y} H310`} />
        ))}
      </g>
      <rect x={236} y={20} width={26} height={34} fill={C.navy600} />
      {look.snow ? <rect x={233} y={16} width={32} height={7} rx={3} fill={C.white} /> : null}
      <path d="M12 132 L50 45 H290 L328 132 Z" fill={look.roof} stroke={C.navy600} strokeWidth={2} strokeLinejoin="round" />
      {look.snow ? <path d="M30 118 L24 132 H316 L310 118 Z" fill={C.snowShade} /> : <path d="M40 74 H300 M30 100 H310" stroke={C.navy700} strokeWidth={2} />}
      {/* Gutter and downspout. */}
      <rect x={8} y={128} width={324} height={8} rx={2} fill={C.white} />
      <rect x={18} y={136} width={6} height={142} fill={C.white} />
      {/* Windows, lit. */}
      {[52, 104].map((x) => (
        <g key={x}>
          <rect x={x - 3} y={179} width={50} height={58} rx={2} fill={C.white} />
          <rect x={x} y={182} width={44} height={52} fill={C.sunSoft} />
          <path d={`M${x + 22} 182 V234 M${x} 208 H${x + 44}`} stroke={C.white} strokeWidth={3} />
        </g>
      ))}
      {/* Door, lamp and steps. */}
      <rect x={172} y={192} width={46} height={88} fill={C.white} />
      <rect x={176} y={196} width={38} height={84} fill={C.skyDeep} />
      <rect x={182} y={204} width={26} height={22} fill={C.sunSoft} />
      <circle cx={208} cy={242} r={2.5} fill={C.sun} />
      <rect x={262} y={186} width={10} height={14} rx={2} fill={C.sun} />
      <rect x={168} y={280} width={54} height={9} fill={C.stone} />
      <rect x={164} y={289} width={62} height={9} fill={C.white} />

      {/* Walkway and driveway. */}
      <path d="M170 298 H220 L234 400 H158 Z" fill={look.walk} />
      <path d="M300 318 H392 L420 400 H240 Z" fill={look.drive} />
      {look.snow ? (
        <g fill={C.snowShade}>
          <path d="M150 400 Q146 340 164 300 L170 298 L158 400 Z" />
          <path d="M234 400 L220 298 L226 300 Q246 340 244 400 Z" />
          <path d="M226 400 Q250 330 296 312 L300 318 L240 400 Z" />
          <path d="M392 318 L398 312 Q430 350 440 400 H420 Z" />
        </g>
      ) : null}

      {/* Hedges under the windows. */}
      <Bush x={38} y={256} w={38} fill={C.grass} snow={look.snow} />
      <Bush x={76} y={256} w={38} fill={C.grassDeep} snow={look.snow} />
      <Bush x={114} y={256} w={38} fill={C.grass} snow={look.snow} />

      {/* Near trees, either side. */}
      <Pine x={-290} y={332} s={1.7} fill={look.tree} snow={look.snow} />
      <Pine x={480} y={336} s={1.9} fill={look.treeAlt} snow={look.snow} />

      {tractor ? (
        // A PVS tractor with a rear blower, working the driveway.
        <g transform="translate(296 334)">
          <rect x={-18} y={8} width={16} height={22} rx={2} fill={C.grassDeep} />
          <rect x={0} y={8} width={48} height={20} rx={3} fill={C.grass} />
          <path d="M14 8 V-14 H40 L46 8 Z" fill={C.navy950} />
          <path d="M18 6 V-10 H38 L42 6 Z" fill={C.skySoft} />
          <rect x={22} y={-19} width={8} height={5} rx={2} fill={C.sun} />
          <circle cx={12} cy={30} r={13} fill={C.navy950} />
          <circle cx={12} cy={30} r={6} fill={C.sun} />
          <circle cx={42} cy={34} r={9} fill={C.navy950} />
          <circle cx={42} cy={34} r={4} fill={C.sun} />
          <path d="M-12 8 Q-16 -14 -40 -22" stroke={C.white} strokeWidth={5} strokeLinecap="round" fill="none" opacity={0.9} />
        </g>
      ) : null}

      {/* Roofline lights. */}
      <path d="M19.6 114.6 L50 45 H290 L320.4 114.6" fill="none" stroke={showLights ? C.navy950 : C.navy600} strokeWidth={1.5} />
      {lightPoints().map((p, i) => (
        <circle key={i} cx={p.x} cy={p.y + 3} r={showLights ? 3.4 : 2} fill={showLights ? LIGHT_COLOURS[i % LIGHT_COLOURS.length] : C.navy600} />
      ))}

      {/* What is chosen. */}
      {selected.map((id) => (
        <path
          key={id}
          d={OUTLINES[id]}
          fill={id === "lights" || id === "gutters" || id === "windows" ? "none" : C.sun}
          fillOpacity={0.22}
          stroke={C.sun}
          strokeWidth={id === "lights" || id === "gutters" ? 7 : 4}
          strokeLinejoin="round"
          strokeLinecap="round"
        />
      ))}
    </svg>
  );
}
