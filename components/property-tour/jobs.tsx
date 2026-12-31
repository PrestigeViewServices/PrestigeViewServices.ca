import * as React from "react";
import type { TourSceneId } from "@/lib/content/property-tour";
import { C, Crew, GarageDoor, Ladder, Leaf, Move, Mower, Shutter, Tractor, TrailerBack, TrailerFront, WalkBehind, YardBag, vars } from "./parts";

type Clip = (name: string) => string;
const LEAVES = ["#D9682B", "#E39A2D", "#B8452A", "#C98A3A"];

/** Fixed scatter, so the server and the browser draw the same thing. */
const spot = (i: number, w: number, h: number) => [Math.round(((i * 0.7549 + 0.13) % 1) * w), Math.round(((i * 0.5698 + 0.41) % 1) * h)] as const;

function Snow({ clip }: { clip: Clip }) {
  return (
    <g>
      <g clipPath={clip("driveway")}>
        <Move y0={0} y1={390} d={4.4} w={0.9}>
          <path d="M740 462 Q800 452 850 464 T960 460 T1140 464 V940 H740 Z" fill="#F7FAFD" />
          <path d="M800 520 q40 -8 80 0 M900 570 q50 -10 90 0 M820 620 q40 -8 70 0" stroke="#DCE7F1" strokeWidth={4} fill="none" strokeLinecap="round" />
        </Move>
      </g>
      <Move x0={893} y0={486} s0={0.62} x1={950} y1={872} s1={1.42} d={4.4} w={0.9}>
        <g className="ptour-during" style={vars({ d: 4, w: 0.9 })}>
          <g className="ptour-puff">
            {/* Blown snow: thin and fast at the chute, wide and loose where it lands. */}
            {["#B9D3E8", C.white].map((fill, k) =>
              [[36, -90, 6], [48, -108, 8], [62, -124, 10], [80, -137, 13], [101, -146, 15], [124, -149, 17], [148, -145, 19], [171, -134, 20], [191, -117, 20], [205, -96, 18], [140, -124, 12], [168, -108, 13], [186, -90, 11]].map(([x, y, r]) => (
                <circle key={`${k}-${x}`} cx={x} cy={y - k * 4} r={r - k * 2.5} fill={fill} />
              ))
            )}
            {[[112, -176, 3], [150, -178, 4], [188, -160, 3.5], [216, -134, 3], [226, -106, 4], [154, -88, 3]].map(([x, y, r]) => <circle key={x} cx={x} cy={y} r={r} fill="#9FC0DA" />)}
          </g>
        </g>
        <Tractor />
      </Move>
    </g>
  );
}

function Walkway({ clip }: { clip: Clip }) {
  return (
    <g>
      <g clipPath={clip("walkway")}>
        <Move y0={0} y1={350} d={4} w={0.9}>
          <path d="M520 472 Q580 464 640 474 T740 472 V940 H520 Z" fill="#F7FAFD" />
        </Move>
      </g>
      <Move x0={650} y0={500} s0={0.85} x1={672} y1={826} s1={1.2} d={4} w={0.9}>
        <g transform="scale(-1 1)">
          <Crew hand={[24, -34]} n={10} w={0.9} />
          <path d="M16 -48 L38 -6" stroke="#8A5A36" strokeWidth={4} strokeLinecap="round" />
          <path d="M30 -12 H52 L50 4 H26 Z" fill="#D5382C" />
        </g>
        <g className="ptour-during" style={vars({ d: 4, w: 0.9 })}>
          <g className="ptour-puff">
            <path d="M-44 -8 Q-70 -44 -108 -30 Q-92 -16 -70 -8 Z" fill={C.white} stroke="#B9D3E8" strokeWidth={3} />
          </g>
        </g>
      </Move>
    </g>
  );
}

function Lights() {
  const pts: [number, number][] = [];
  for (let i = 0; i <= 6; i++) pts.push([354 + i * 11.4, 303 - i * 17]);
  for (let i = 1; i <= 17; i++) pts.push([422 + i * 20, 200]);
  for (let i = 1; i <= 6; i++) pts.push([764 + i * 10.8, 200 + i * 17]);
  const colours = [C.sun, "#FF5A4F", "#3BD27F", C.sky];
  return (
    <g>
      <rect className="ptour-appear" style={vars({ d: 1.2, w: 0.2 })} x={-600} y={-300} width={2400} height={1400} fill="#0E1B3A" fillOpacity={0.46} />
      <path d="M352 306 L422 200 H764 L830 306" fill="none" stroke="#24304A" strokeWidth={3} />
      {pts.map(([x, y], i) => (
        <g key={i}>
          <circle cx={x} cy={y + 4} r={4.5} fill="#4A5670" />
          <g className="ptour-appear" style={vars({ d: 0.25, w: 1.1 + i * 0.1 })}>
            <circle cx={x} cy={y + 4} r={13} fill={colours[i % 4]} opacity={0.3} />
            <circle cx={x} cy={y + 4} r={5.6} fill={colours[i % 4]} />
          </g>
        </g>
      ))}
      <g className="ptour-appear" style={vars({ d: 0.8, w: 1.2 })} fill="#FFD98A">
        <rect x={436} y={334} width={122} height={80} opacity={0.8} />
        <rect x={708} y={336} width={62} height={58} opacity={0.8} />
        <path d="M475 334 v80 M517 334 v80 M739 336 v58" stroke={C.white} strokeWidth={4} />
      </g>
    </g>
  );
}

function Spring() {
  return (
    <g>
      <ellipse cx={520} cy={566} rx={50} ry={9} fill="#5E8440" opacity={0.4} />
      {[498, 530].map((x, i) => (
        <g key={x} transform={`translate(${x} ${562 + i * 5})`}><g className="ptour-pop" style={vars({ w: 0.7 + i * 0.2 })}><YardBag /></g></g>
      ))}
      {Array.from({ length: 22 }, (_, i) => {
        const [x, y] = spot(i, 340, 96);
        return (
          <g key={i} className="ptour-carry" style={vars({ x0: 120 + x, y0: 526 + y, x1: 500 + (i % 4) * 10, y1: 526, ym: 480 + (i % 3) * 14, rm: 90, r1: 200, d: 0.8, w: 1.1 + (340 - x) * 0.0005 + i * 0.14 })}>
            {i % 3 ? <Leaf colour={i % 2 ? "#8C6A45" : "#A47C4C"} k={1.1} /> : <path d="M-18 4 L16 -4 M0 0 L8 -11 M-6 1 L-12 -8" stroke="#6B4C35" strokeWidth={3.4} strokeLinecap="round" />}
          </g>
        );
      })}
      <Move x0={190} y0={600} x1={440} y1={600} d={3.6} w={1}>
        <Crew hand={[26, -38]} n={9} />
        <path d="M14 -62 L48 -4" stroke="#8A5A36" strokeWidth={4} strokeLinecap="round" />
        <path d="M48 -6 L36 4 M48 -6 L46 6 M48 -6 L56 4 M48 -6 L64 0" stroke="#2F6F52" strokeWidth={3} strokeLinecap="round" />
      </Move>
    </g>
  );
}

/** Long grass, still uncut. */
function LongGrass({ y, h }: { y: number; h: number }) {
  const blades = Array.from({ length: 34 }, (_, i) => `L${i * 20 + 4} ${y - 13 - (i % 3) * 4} L${i * 20 + 12} ${y - 2}`).join(" ");
  return <path d={`M-20 ${y + h} L-20 ${y} ${blades} L700 ${y} V${y + h} Z`} fill="#4E8436" />;
}

function Mowing({ clip }: { clip: Clip }) {
  const D = 4.4, W = 0.9;
  return (
    <g>
      <g clipPath={clip("lawn")}>
        <Move x0={30} x1={620} d={D * 0.46} w={W}><LongGrass y={516} h={50} /></Move>
        <Move x0={0} x1={-800} d={D * 0.5} w={W + D * 0.5}><LongGrass y={572} h={240} /></Move>
      </g>
      <g className="ptour-passes" style={vars({ d: D, w: W })}>
        <g className="ptour-during" style={vars({ d: D, w: W })}>
          <g className="ptour-puff" fill="#A6D27E">{[[-60, -14], [-74, -24], [-52, -30], [-84, -8]].map(([x, y]) => <circle key={x} cx={x} cy={y} r={3} />)}</g>
        </g>
        <Mower />
      </g>
    </g>
  );
}

function crossing(children: React.ReactNode) {
  return <Move x0={90} y0={600} x1={560} y1={600} d={3.8} w={0.9}>{children}</Move>;
}

function Aeration() {
  return (
    <g>
      {Array.from({ length: 46 }, (_, i) => {
        const [x, y] = spot(i, 440, 54);
        return (
          <g key={i} transform={`translate(${96 + x} ${566 + y})`}>
            <g className="ptour-pop" style={vars({ w: 1 + (x / 470) * 3.8 })}>
              <ellipse cx={0} cy={2} rx={5} ry={2.6} fill="#3E2C1E" />
              <rect x={4} y={-7} width={11} height={5} rx={2.5} fill="#7A583C" transform="rotate(-18)" />
            </g>
          </g>
        );
      })}
      {crossing(<WalkBehind colour="#C93B2E" drum />)}
    </g>
  );
}

function Overseeding({ clip }: { clip: Clip }) {
  return (
    <g>
      <g clipPath={clip("lawn")} fill="#B39A63">
        {[[170, 584, 62, 17], [300, 612, 76, 19], [430, 580, 58, 15]].map(([x, y, rx, ry]) => (
          <g key={x} className="ptour-vanish" style={vars({ d: 1.2, w: 3.4 })}><ellipse cx={x} cy={y} rx={rx} ry={ry} /></g>
        ))}
      </g>
      {Array.from({ length: 60 }, (_, i) => {
        const [x, y] = spot(i, 420, 56);
        return (
          <g key={i} transform={`translate(${104 + x} ${566 + y})`}>
            <g className="ptour-pop" style={vars({ w: 2.4 + (x / 470) * 2.4 })}>
              <path d="M0 0 Q-1 -8 -6 -13 M0 0 Q0 -9 1 -16 M0 0 Q2 -8 7 -12" stroke="#4E9A3A" strokeWidth={2.6} fill="none" strokeLinecap="round" />
            </g>
          </g>
        );
      })}
      {crossing(
        <>
          <g transform="translate(-34 0)"><Crew hand={[22, -42]} busy={false} /></g>
          <path d="M-12 -42 L12 -14" stroke={C.ink} strokeWidth={4} />
          <path d="M-2 -44 H36 L24 -18 H10 Z" fill={C.sun} />
          <circle cx={17} cy={-8} r={9} fill={C.ink} />
          <g className="ptour-during" style={vars({ d: 3.8, w: 0.9 })}>
            <g className="ptour-puff" fill="#F0DDA6">{[[42, -14], [54, -20], [50, -6], [66, -12], [72, -2], [-10, -8]].map(([x, y]) => <circle key={x} cx={x} cy={y} r={2.6} />)}</g>
          </g>
        </>
      )}
    </g>
  );
}

function Dethatching({ clip }: { clip: Clip }) {
  return (
    <g>
      <g clipPath={clip("lawn")}>
        <Move x0={90} x1={620} d={3.8} w={0.9}><rect x={-40} y={556} width={700} height={80} fill="#B7A163" opacity={0.75} /></Move>
      </g>
      {Array.from({ length: 24 }, (_, i) => {
        const [x, y] = spot(i, 430, 48);
        return (
          <g key={i} transform={`translate(${94 + x} ${572 + y})`}>
            <g className="ptour-pop" style={vars({ w: 1.1 + (x / 470) * 3.8 })}>
              <path d="M-15 2 Q-8 -12 0 -8 Q9 -14 15 2 Z" fill="#CDB877" />
              <path d="M-9 0 L-12 -9 M0 -2 L2 -13 M8 0 L13 -8" stroke="#A58F52" strokeWidth={2} strokeLinecap="round" />
            </g>
          </g>
        );
      })}
      {crossing(<WalkBehind colour="#2E8A93" />)}
    </g>
  );
}

function Hedges() {
  const xs = [62, 82, 102, 122, 142, 162, 182, 202, 222, 240];
  const at = (x: number) => 1 + ((x - 50) / 200) * 3.2;
  return (
    <g>
      {xs.map((x, i) => (
        <g key={x} className="ptour-drop" style={vars({ x1: 12, y1: 104, w: at(x) })}>
          <path d={`M${x - 14} 410 Q${x - 12} ${380 - (i % 3) * 8} ${x - 3} ${376 - (i % 4) * 7} Q${x + 8} ${382 - (i % 2) * 10} ${x + 14} 410 Z`} fill={i % 2 ? "#3F8050" : "#2F6A3F"} />
        </g>
      ))}
      {xs.map((x, i) => (
        <g key={`c${x}`} transform={`translate(${x + 6} ${502 + (i % 3) * 5})`}>
          <g className="ptour-pop" style={vars({ w: at(x) + 0.7 })}><path d="M-12 2 Q-4 -10 4 -4 Q11 -8 14 2 Z" fill="#4C8F58" /></g>
        </g>
      ))}
      <Move x0={10} y0={520} x1={236} y1={520} d={3.6} w={0.9}>
        <Crew hand={[20, -66]} n={9} />
        <path d="M8 -46 L34 -106" stroke={C.ink} strokeWidth={5} strokeLinecap="round" />
        <rect x={0} y={-50} width={16} height={12} rx={3} fill="#F07A22" />
        <path d="M22 -112 H78" stroke="#DDE3EA" strokeWidth={6} />
        <path d="M24 -116 l5 -5 l5 5 l5 -5 l5 5 l5 -5 l5 5 l5 -5 l5 5 l5 -5 l5 5" stroke="#DDE3EA" strokeWidth={3} fill="none" />
      </Move>
    </g>
  );
}

function Landscaping() {
  const plants: [number, "shrub" | "flower", string][] = [
    [418, "shrub", "#2F6644"], [444, "flower", "#E4572E"], [462, "flower", C.sun], [484, "shrub", "#7FA353"], [508, "flower", "#C85A9E"],
    [526, "flower", C.white], [548, "shrub", "#2F6644"], [572, "flower", C.sun], [586, "flower", "#E4572E"],
  ];
  return (
    <g>
      <g className="ptour-appear" style={vars({ d: 0.9, w: 0.8 })}>
        <path d="M396 474 H600 Q606 500 562 502 H420 Q386 500 396 474 Z" fill="#3B2418" />
        <path d="M390 484 Q390 504 422 505 H562 Q608 504 606 484" fill="none" stroke="#D9D3C6" strokeWidth={5} />
        {Array.from({ length: 20 }, (_, i) => { const [x, y] = spot(i, 180, 20); return <rect key={i} x={408 + x} y={478 + y} width={8} height={3} rx={1.5} fill="#6B4530" />; })}
      </g>
      {plants.map(([x, kind, colour], i) => (
        <g key={x} transform={`translate(${x} ${490 + (i % 2) * 5})`}>
          <g className="ptour-pop" style={vars({ w: 1.7 + i * 0.28 })}>
            {kind === "shrub" ? (
              <path d="M-19 0 Q-24 -22 -8 -30 Q4 -38 14 -26 Q24 -18 18 0 Z" fill={colour} />
            ) : (
              <g>
                <path d="M0 0 V-17 M0 -4 L-7 -10 M0 -6 L7 -12" stroke="#3E8A45" strokeWidth={3} strokeLinecap="round" />
                {[0, 72, 144, 216, 288].map((r) => <circle key={r} cx={0} cy={-26} r={4.4} fill={colour} transform={`rotate(${r} 0 -21)`} />)}
                <circle cx={0} cy={-21} r={3} fill="#7A4A1D" />
              </g>
            )}
          </g>
        </g>
      ))}
      <Move x0={366} y0={524} x1={560} y1={524} d={3} w={1.4}><g transform="scale(0.82)"><Crew hand={[24, -22]} n={7} w={1.4} /><path d="M20 -26 L34 -6" stroke="#8A5A36" strokeWidth={4} /><path d="M30 -10 L42 0 L32 6 Z" fill="#9AA3AF" /></g></Move>
    </g>
  );
}

function Fall() {
  return (
    <g>
      <g transform="translate(520 612)">
        <g className="ptour-pop" style={vars({ w: 3.2 })}>
          <path d="M-72 4 Q-54 -34 -20 -38 Q6 -58 32 -36 Q62 -30 74 4 Z" fill="#C4622B" />
          {Array.from({ length: 16 }, (_, i) => { const [x, y] = spot(i, 104, 28); return <g key={i} transform={`translate(${-50 + x} ${-28 + y})`}><Leaf colour={LEAVES[i % 4]} k={1.3} /></g>; })}
        </g>
      </g>
      {Array.from({ length: 52 }, (_, i) => {
        const [x, y] = spot(i, 420, 118);
        return (
          <g key={i} className="ptour-carry" style={vars({ x0: 60 + x, y0: 512 + y, x1: 480 + (i % 9) * 9, y1: 606 - (i % 5) * 7, ym: 500 + (i % 6) * 14, rm: 160, r1: 340, d: 1.1, w: 1 + (x / 420) * 2.4 })}>
            <Leaf colour={LEAVES[i % 4]} k={1.15} />
          </g>
        );
      })}
      <Move x0={40} y0={610} x1={372} y1={610} d={3.4} w={0.9}>
        <rect x={-26} y={-62} width={15} height={28} rx={4} fill="#F07A22" />
        <Crew hand={[24, -34]} n={8} />
        <path d="M-14 -40 Q0 -26 24 -33 L58 -16" stroke={C.ink} strokeWidth={8} strokeLinecap="round" fill="none" />
        <g className="ptour-during" style={vars({ d: 3.4, w: 0.9 })}><path d="M66 -18 h34 M68 -8 h44 M64 -28 h28" stroke={C.white} strokeWidth={3} strokeLinecap="round" opacity={0.7} /></g>
      </Move>
    </g>
  );
}

function Windows({ clip }: { clip: Clip }) {
  return (
    <g>
      <g clipPath={clip("window")}>
        <Move y0={0} y1={84} d={3} w={1.1}>
          <rect x={436} y={334} width={122} height={80} fill="#B9B59B" opacity={0.88} />
          <path d="M448 350 q20 -8 36 4 M500 372 q18 -10 40 2 M452 392 q24 -10 50 0" stroke="#8F8A70" strokeWidth={6} fill="none" opacity={0.7} strokeLinecap="round" />
          <path d="M436 334 H558 V340 q-10 6 -20 0 t-20 0 t-20 0 t-20 0 t-20 0 t-22 0 Z" fill={C.white} />
        </Move>
      </g>
      <Move x0={0} y0={0} x1={0} y1={78} d={3} w={1.1}>
        <rect x={438} y={328} width={118} height={6} rx={2} fill={C.ink} />
        <path d="M497 332 V356" stroke="#C6CCD4" strokeWidth={6} strokeLinecap="round" />
      </Move>
      <g transform="translate(478 486)">
        <Crew hand={[20, -88]} n={9} w={1.1} />
        <rect x={-20} y={-40} width={11} height={16} rx={2} fill={C.sky} />
      </g>
      <g transform="translate(560 492)"><path d="M-15 -20 H15 L12 0 H-12 Z" fill="#2B7FD0" /><path d="M-15 -20 Q0 -40 15 -20" stroke={C.ink} strokeWidth={2.5} fill="none" /></g>
      {[[458, 352, 1], [532, 372, 0.75], [506, 346, 0.6]].map(([x, y, k], i) => (
        <g key={x} transform={`translate(${x} ${y}) scale(${k})`}><g className="ptour-pop" style={vars({ w: 4 + i * 0.2 })}><path d="M0 -17 L4 -4 L17 0 L4 4 L0 17 L-4 4 L-17 0 L-4 -4 Z" fill={C.white} /></g></g>
      ))}
    </g>
  );
}

function Gutters() {
  const xs = Array.from({ length: 13 }, (_, i) => 608 + i * 17);
  return (
    <g>
      {xs.map((x, i) => (
        <g key={x} className="ptour-drop" style={vars({ x1: 14, y1: 148, w: 1.1 + i * 0.18 })}>
          <path d={`M${x - 11} 303 Q${x} ${284 - (i % 3) * 4} ${x + 11} 303 Z`} fill="#5D4630" />
          <g transform={`translate(${x} 293)`}><Leaf colour={LEAVES[i % 4]} k={1.05} /></g>
        </g>
      ))}
      <Move x0={626} y0={478} x1={776} y1={478} d={2.6} w={1}>
        <Ladder h={182} />
        <g transform="translate(0 -104)"><Crew hand={[22, -76]} n={7} /></g>
      </Move>
      <g className="ptour-appear" style={vars({ d: 0.4, w: 3.7 })}>
        <path d="M600 302 H836" stroke="#8FD0F0" strokeWidth={4} strokeDasharray="22 7" />
        <path d="M818 466 Q828 470 830 484" stroke="#8FD0F0" strokeWidth={9} strokeLinecap="round" fill="none" />
        <ellipse cx={834} cy={490} rx={22} ry={5} fill="#8FD0F0" />
        <g className="ptour-puff" fill="#D5EEFA"><circle cx={846} cy={478} r={3.4} /><circle cx={820} cy={482} r={2.8} /><circle cx={854} cy={486} r={2.6} /></g>
      </g>
    </g>
  );
}

function Siding({ clip }: { clip: Clip }) {
  return (
    <g>
      {/* Grime sits on the siding only: the door, flag and window stay as they are. */}
      <g clipPath={clip("siding")}>
        <Move x0={0} x1={214} d={3.6} w={1}>
          <path d="M600 306 H810 V462 H600 Z" fill="#76804F" opacity={0.62} />
          <path d="M672 420 q14 -20 30 -4 q18 -16 30 2 q18 -10 30 6 v38 h-90 Z M680 316 q30 16 60 0 q30 14 58 0 v-10 H680 Z" fill="#59633A" opacity={0.5} />
          <path d="M594 306 q12 14 0 28 t0 28 t0 28 t0 28 t0 28 t0 20 h16 V306 Z" fill={C.white} opacity={0.92} />
        </Move>
      </g>
      <Move x0={584} y0={500} x1={776} y1={500} d={3.6} w={1}>
        <Crew hand={[18, -60]} n={9} />
        <path d="M8 -36 L40 -148" stroke="#DDE3EA" strokeWidth={4.5} strokeLinecap="round" />
        <rect x={24} y={-160} width={34} height={12} rx={3} fill={C.sky} transform="rotate(-10 40 -154)" />
        <g className="ptour-during" style={vars({ d: 3.6, w: 1 })}><g className="ptour-puff" fill={C.white}>{[[24, -138], [54, -132], [38, -120], [62, -150], [18, -154]].map(([x, y], i) => <circle key={i} cx={x} cy={y} r={4 + (i % 3)} opacity={0.9} />)}</g></g>
      </Move>
    </g>
  );
}

function Pressure({ clip }: { clip: Clip }) {
  return (
    <g>
      <g clipPath={clip("driveway")}>
        <Move y0={0} y1={390} d={4} w={0.9}>
          <rect x={740} y={466} width={400} height={480} fill="#4B4A41" opacity={0.85} />
          <path d="M850 500 q30 -12 60 4 q10 20 -24 22 q-40 0 -36 -26 Z M900 580 q40 -14 80 6 q6 26 -40 26 q-46 -4 -40 -32 Z M820 640 q34 -10 60 6 q4 20 -30 20 q-36 -2 -30 -26 Z" fill="#33322B" opacity={0.7} />
          <path d="M740 466 H1140 V474 q-20 8 -40 0 t-40 0 t-40 0 t-40 0 t-40 0 t-40 0 t-40 0 t-40 0 t-40 0 t-40 0 Z" fill="#DDF1FA" />
        </Move>
      </g>
      <Move x0={968} y0={480} s0={0.9} x1={1078} y1={826} s1={1.3} d={4} w={0.9}>
        <g transform="scale(-1 1)">
          <Crew hand={[24, -38]} n={10} w={0.9} />
          <path d="M10 -44 L54 -18" stroke={C.ink} strokeWidth={5} strokeLinecap="round" />
          <g className="ptour-during" style={vars({ d: 4, w: 0.9 })}>
            <path d="M54 -20 L104 -2 L92 14 Z" fill="#E4F5FC" opacity={0.95} />
            <g className="ptour-puff" fill={C.white}><circle cx={104} cy={-4} r={7} /><circle cx={92} cy={-14} r={5} /><circle cx={116} cy={4} r={5} /></g>
          </g>
        </g>
        <path d="M-6 -36 Q46 -10 76 4" stroke={C.ink} strokeWidth={3} fill="none" />
      </Move>
    </g>
  );
}

function Load({ from, to, w, children }: { from: [number, number]; to: [number, number]; w: number; children: React.ReactNode }) {
  return <g className="ptour-carry" style={vars({ x0: from[0], y0: from[1], x1: to[0], y1: to[1], ym: 418, rm: -10, r1: 0, d: 1.1, w })}>{children}</g>;
}

function Junk() {
  return (
    <g>
      <TrailerBack />
      <Load from={[850, 520]} to={[1046, 530]} w={1}>
        <path d="M-34 0 V-22 Q-34 -32 -24 -32 H24 Q34 -32 34 -22 V0 Z" fill="#8C4A5E" /><path d="M-40 4 V-14 H-30 V-8 H30 V-14 H40 V4 Z" fill="#A55A70" />
      </Load>
      <Load from={[916, 516]} to={[1100, 530]} w={1.9}>
        <rect x={-15} y={-56} width={30} height={58} rx={3} fill="#E8ECF0" /><path d="M-15 -34 H15 M-9 -48 V-40 M-9 -28 V-14" stroke="#9AA3AF" strokeWidth={3} />
      </Load>
      <Load from={[960, 540]} to={[1072, 506]} w={2.8}>
        <rect x={-44} y={-13} width={88} height={14} rx={6} fill="#DCD3EA" /><path d="M-40 -6 H40" stroke="#B3A6CC" strokeWidth={2} />
      </Load>
      <Load from={[880, 560]} to={[1134, 526]} w={3.6}>
        <path d="M-13 0 Q-20 -24 -4 -27 L-7 -35 H7 L4 -27 Q20 -24 13 0 Z" fill="#2F3541" />
      </Load>
      <TrailerFront />
      <Move x0={924} y0={566} x1={972} y1={570} d={3.4} w={1}><Crew hand={[26, -48]} n={9} /></Move>
    </g>
  );
}

function Cleanout({ clip }: { clip: Clip }) {
  const box = (k = 1, colour = "#C2945B") => (
    <g transform={`scale(${k})`}><rect x={-17} y={-26} width={34} height={26} fill={colour} /><path d="M-17 -17 H17 M0 -26 V-17" stroke="#97703F" strokeWidth={2.5} /></g>
  );
  return (
    <g>
      <g clipPath={clip("garage")}>
        <rect x={824} y={364} width={138} height={106} fill="#39404E" />
        <path d="M824 398 H962" stroke="#5A6375" strokeWidth={5} />
        <Move y0={0} y1={-98} d={0.9} w={0.7} e="ease-in-out"><GarageDoor /></Move>
      </g>
      <TrailerBack />
      <Load from={[846, 468]} to={[1032, 530]} w={1.9}>{box(1.05)}</Load>
      <Load from={[884, 468]} to={[1070, 530]} w={2.4}>{box(1.1, "#B38750")}</Load>
      <Load from={[922, 468]} to={[1108, 530]} w={2.9}>{box(1)}</Load>
      <Load from={[866, 442]} to={[1052, 506]} w={3.4}>{box(0.9, "#D0A46B")}</Load>
      <Load from={[946, 468]} to={[1132, 526]} w={3.9}><path d="M-9 0 L-6 -52 Q0 -60 6 -52 L9 0 Z" fill="#4F8FB8" /></Load>
      <TrailerFront />
      <Move x0={920} y0={526} x1={970} y1={570} d={3} w={1.8}><Crew hand={[26, -48]} n={8} w={1.8} /></Move>
    </g>
  );
}

function TouchUps() {
  return (
    <g>
      {/* Hung by its top corner, then swung back into place. */}
      <g transform="translate(570 331)">
        <Move r0={-15} r1={0} d={1.1} w={2} e="cubic-bezier(0.3, 1.5, 0.5, 1)"><g transform="translate(-570 -331)"><Shutter x={567} y={328} h={92} /></g></Move>
      </g>
      <circle cx={575} cy={333} r={2.6} fill="#D9DEE5" />
      <g className="ptour-pop" style={vars({ w: 3.4 })}><circle cx={575} cy={414} r={2.6} fill="#D9DEE5" /></g>
      <g transform="translate(612 488) scale(-1 1)">
        <Crew hand={[24, -72]} n={10} w={1.6} />
        <path d="M22 -70 L36 -84" stroke="#8A5A36" strokeWidth={4.5} strokeLinecap="round" />
        <rect x={27} y={-94} width={20} height={9} rx={2} fill="#59606C" transform="rotate(-42 37 -89)" />
      </g>
      <g transform="translate(652 492)"><rect x={-19} y={-17} width={38} height={17} rx={2} fill="#C93B2E" /><path d="M-9 -17 V-24 H9 V-17" stroke={C.ink} strokeWidth={3} fill="none" /></g>
    </g>
  );
}

function Maintenance() {
  const marks: [number, number][] = [[600, 250], [497, 374], [150, 446], [330, 580], [636, 590], [893, 420], [900, 580]];
  return (
    <g>
      {marks.map(([x, y], i) => (
        <g key={i} transform={`translate(${x} ${y})`}>
          <g className="ptour-pop" style={vars({ w: 0.9 + i * 0.42 })}>
            <circle r={24} fill={C.sun} /><path d="M-10 0 L-3 8 L11 -8" stroke={C.ink} strokeWidth={6} strokeLinecap="round" strokeLinejoin="round" fill="none" />
          </g>
        </g>
      ))}
      <g transform="translate(424 616)"><Crew busy={false} hand={[22, -84]} /></g>
      <g transform="translate(470 620)"><Crew busy={false} hand={[14, -32]} /></g>
    </g>
  );
}

const JOBS: Record<TourSceneId, React.ComponentType<{ clip: Clip }>> = {
  snow: Snow, walkway: Walkway, lights: Lights, spring: Spring, mowing: Mowing, aeration: Aeration, overseeding: Overseeding,
  dethatching: Dethatching, hedges: Hedges, landscaping: Landscaping, fall: Fall, windows: Windows, gutters: Gutters, siding: Siding,
  pressure: Pressure, junk: Junk, cleanout: Cleanout, touchups: TouchUps, maintenance: Maintenance,
};

export function JobAnimation({ id, clip }: { id: TourSceneId; clip: Clip }) {
  const Job = JOBS[id];
  return <Job clip={clip} />;
}
