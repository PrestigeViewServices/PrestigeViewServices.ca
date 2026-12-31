import * as React from "react";

export const C = {
  white: "#FFFFFF",
  navy: "#1D3357",
  sun: "#FFC317",
  sky: "#38B6FF",
  grass: "#1F9D55",
  shirt: "#8B9099",
  pants: "#B98A54",
  ink: "#20242E",
  skin: "#C98F6B",
} as const;

export const DRIVEWAY = "M822 470 H964 L1110 900 H770 Z";
export const WALKWAY = "M604 480 H668 L716 900 H540 Z";
export const LAWN = "M40 498 H590 L556 780 H-60 Z";

type Vars = Partial<Record<"x0" | "y0" | "x1" | "y1" | "ym", number>> & {
  r0?: number; r1?: number; rm?: number; s0?: number; s1?: number;
  /** Seconds: how long, and how long to wait first. */
  d?: number; w?: number; n?: number; e?: string;
};

/** Animation settings as CSS variables. */
export function vars(v: Vars): React.CSSProperties {
  const out: Record<string, string> = {};
  for (const [k, val] of Object.entries(v)) {
    if (val === undefined) continue;
    const unit = /^[xy]/.test(k) ? "px" : /^r/.test(k) ? "deg" : k === "d" || k === "w" ? "s" : "";
    out[`--${k}`] = `${val}${unit}`;
  }
  return out as React.CSSProperties;
}

export function Move({ children, ...v }: Vars & { children: React.ReactNode }) {
  return <g className="ptour-move" style={vars(v)}>{children}</g>;
}

/**
 * A PVS crew member, feet at 0,0, about 82 tall, facing right. Grey shirt,
 * cap and tan work pants, like the real crew. `hand` is where both hands go.
 */
export function Crew({ hand = [24, -42], busy = true, n = 9, w = 1 }: { hand?: [number, number]; busy?: boolean; n?: number; w?: number }) {
  return (
    <g className={busy ? "ptour-work" : undefined} style={vars({ n, w })}>
      <path d="M-7 -36 L-9 -3 M6 -36 L9 -3" stroke={C.pants} strokeWidth={10} strokeLinecap="round" />
      <path d="M-13 0 h12 M5 0 h13" stroke={C.ink} strokeWidth={6} strokeLinecap="round" />
      <path d="M-13 -34 L-11 -60 Q0 -68 11 -60 L13 -34 Z" fill={C.shirt} />
      <circle cx={-4} cy={-52} r={2.6} fill={C.sun} />
      <rect x={0} y={-54} width={7} height={4} rx={1} fill={C.sky} />
      <path d={`M7 -57 Q${(7 + hand[0]) / 2 + 2} ${Math.max(-44, (hand[1] - 57) / 2 + 6)} ${hand[0]} ${hand[1]}`} stroke={C.shirt} strokeWidth={7} strokeLinecap="round" fill="none" />
      <circle cx={hand[0]} cy={hand[1]} r={4.4} fill={C.skin} />
      <circle cx={1} cy={-72} r={9} fill={C.skin} />
      <path d="M-9 -73 Q-8 -84 2 -83 Q11 -82 11 -75 L19 -73 L18 -71 H-8 Z" fill={C.ink} />
    </g>
  );
}

export function Ladder({ h }: { h: number }) {
  const rungs = Math.floor(h / 15);
  return (
    <g stroke="#C6CCD4" strokeWidth={4} strokeLinecap="round">
      <path d={`M-10 0 L-8 ${-h} M12 0 L10 ${-h}`} />
      {Array.from({ length: rungs }, (_, i) => (
        <path key={i} d={`M-9 ${-10 - i * 15} H11`} strokeWidth={3} />
      ))}
    </g>
  );
}

/** A tractor seen from the front, coming down the driveway. */
export function Tractor() {
  return (
    <g>
      <rect x={-52} y={-24} width={104} height={24} rx={3} fill={C.sun} />
      <rect x={-52} y={-8} width={104} height={8} fill="#D79F00" />
      <rect x={-46} y={-54} width={20} height={52} rx={6} fill={C.ink} />
      <rect x={26} y={-54} width={20} height={52} rx={6} fill={C.ink} />
      <path d="M-27 -104 H27 L31 -52 H-31 Z" fill={C.navy} />
      <path d="M-21 -98 H21 L24 -62 H-24 Z" fill="#A9D8EE" />
      <rect x={-24} y={-66} width={48} height={44} rx={5} fill={C.grass} />
      <path d="M-14 -56 H14 M-14 -49 H14 M-14 -42 H14" stroke="#0F6B38" strokeWidth={3.5} />
      <text x={0} y={-27} textAnchor="middle" fontSize={11} fontWeight={800} fill={C.white} fontFamily="inherit">PVS</text>
      <circle cx={-18} cy={-32} r={4.5} fill="#FFF3C9" />
      <circle cx={18} cy={-32} r={4.5} fill="#FFF3C9" />
      <rect x={-7} y={-112} width={14} height={8} rx={3} fill="#FF8A1F" />
      <rect x={-34} y={-24} width={13} height={24} rx={4} fill={C.ink} />
      <rect x={21} y={-24} width={13} height={24} rx={4} fill={C.ink} />
    </g>
  );
}

/** Stand-on mower with its operator, facing right. */
export function Mower() {
  return (
    <g>
      <g transform="translate(-20 -9)"><Crew hand={[27, -44]} busy={false} /></g>
      <rect x={-32} y={-13} width={26} height={5} fill={C.ink} />
      <path d="M-8 -52 H8 L14 -14 H-10 Z" fill={C.grass} />
      <rect x={6} y={-38} width={30} height={24} rx={4} fill={C.ink} />
      <path d="M-16 -13 H52 L46 -4 H-12 Z" fill={C.grass} />
      <circle cx={-6} cy={-10} r={12} fill={C.ink} />
      <circle cx={-6} cy={-10} r={5.5} fill={C.sun} />
      <circle cx={48} cy={-5} r={6} fill={C.ink} />
      <circle cx={48} cy={-5} r={2.5} fill={C.sun} />
    </g>
  );
}

/** A walk-behind machine and the person pushing it, facing right. */
export function WalkBehind({ colour, drum }: { colour: string; drum?: boolean }) {
  return (
    <g>
      <g transform="translate(-34 0)"><Crew hand={[22, -42]} busy={false} /></g>
      <path d="M-12 -42 L10 -16" stroke={C.ink} strokeWidth={4} strokeLinecap="round" />
      <rect x={4} y={-26} width={42} height={18} rx={3} fill={colour} />
      <rect x={14} y={-38} width={20} height={13} rx={2} fill={C.ink} />
      {drum ? (
        <g>
          <circle cx={26} cy={-6} r={11} fill="#59606C" />
          <path d="M26 -20 V8 M12 -6 H40 M16 -16 L36 4 M36 -16 L16 4" stroke="#59606C" strokeWidth={3} />
        </g>
      ) : null}
      <circle cx={10} cy={-5} r={6.5} fill={C.ink} />
      <circle cx={44} cy={-5} r={6.5} fill={C.ink} />
    </g>
  );
}

/** Dump trailer. Drawn in two halves so loads land between them. */
export function TrailerBack() {
  return <path d="M1010 500 H1150 V548 H1010 Z" fill="#12161F" />;
}
export function TrailerFront() {
  return (
    <g>
      <path d="M1000 512 H1160 L1154 560 H1006 Z" fill="#2B3240" />
      <path d="M1000 512 H1160 V519 H1000 Z" fill="#475064" />
      <path d="M1034 519 V560 M1080 519 V560 M1126 519 V560" stroke="#475064" strokeWidth={4} />
      <rect x={1050} y={528} width={60} height={22} fill={C.white} />
      <text x={1080} y={544} textAnchor="middle" fontSize={15} fontWeight={800} fill={C.navy} fontFamily="inherit">PVS</text>
      <path d="M1160 552 H1196" stroke="#475064" strokeWidth={6} />
      {[1058, 1096].map((x) => (
        <g key={x}>
          <circle cx={x} cy={565} r={15} fill={C.ink} />
          <circle cx={x} cy={565} r={7} fill="#C6CCD4" />
        </g>
      ))}
    </g>
  );
}

export function Leaf({ colour = "#D9682B", k = 1 }: { colour?: string; k?: number }) {
  return <path transform={`scale(${k})`} d="M0 -7 L2 -3 L7 -4 L5 0 L7 4 L1 3 L0 8 L-1 3 L-7 4 L-5 0 L-7 -4 L-2 -3 Z" fill={colour} />;
}

export function YardBag() {
  return (
    <g>
      <path d="M-14 0 L-16 -40 L-10 -44 L-4 -40 L4 -44 L10 -40 L16 -43 L14 0 Z" fill="#C2945B" />
      <path d="M-15 -30 H15" stroke="#A87B45" strokeWidth={2} />
    </g>
  );
}

export function Shutter({ x, y, h }: { x: number; y: number; h: number }) {
  return (
    <g>
      <rect x={x} y={y} width={17} height={h} fill={C.navy} />
      {Array.from({ length: 8 }, (_, i) => (
        <rect key={i} x={x + 3} y={y + 6 + i * ((h - 10) / 8)} width={11} height={3} fill="#34507E" />
      ))}
    </g>
  );
}

export function GarageDoor() {
  return (
    <g>
      <rect x={824} y={364} width={138} height={106} fill="#F3EEE4" />
      <path d="M824 391 H962 M824 417 H962 M824 443 H962" stroke="#D3CBBB" strokeWidth={2.5} />
      {[832, 866, 900, 934].map((x) => (
        <rect key={x} x={x} y={370} width={22} height={14} fill="#5B7F95" />
      ))}
    </g>
  );
}
