/**
 * A small static map: OpenStreetMap tiles as plain images with numbered pins
 * on top. No map library and no scripts, so it renders on the server and
 * works on any phone. Pin positions are worked out here with the standard
 * web-map projection; the only thing fetched from outside is the background
 * picture tiles (the browser tells OpenStreetMap which map squares it is
 * looking at, never a client's name or address).
 */

export type MapPin = { lat: number; lng: number; label: string; color: string; title: string; href?: string; dim?: boolean };

const W = 640;
const H = 400;
const TILE = 256;
const PAD = 48;

function project(lat: number, lng: number, z: number) {
  const scale = TILE * 2 ** z;
  const rad = (Math.max(-85, Math.min(85, lat)) * Math.PI) / 180;
  return { x: ((lng + 180) / 360) * scale, y: ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * scale };
}

/** PURE. Zoom and top-left corner (in map pixels) that fit every point in the frame. */
export function fitView(points: { lat: number; lng: number }[]): { z: number; ox: number; oy: number } {
  let z = 16;
  for (; z > 3; z--) {
    const ps = points.map((p) => project(p.lat, p.lng, z));
    const spanX = Math.max(...ps.map((p) => p.x)) - Math.min(...ps.map((p) => p.x));
    const spanY = Math.max(...ps.map((p) => p.y)) - Math.min(...ps.map((p) => p.y));
    if (spanX <= W - PAD * 2 && spanY <= H - PAD * 2) break;
  }
  const ps = points.map((p) => project(p.lat, p.lng, z));
  const cx = (Math.max(...ps.map((p) => p.x)) + Math.min(...ps.map((p) => p.x))) / 2;
  const cy = (Math.max(...ps.map((p) => p.y)) + Math.min(...ps.map((p) => p.y))) / 2;
  return { z, ox: Math.round(cx - W / 2), oy: Math.round(cy - H / 2) };
}

export function TileMap({ pins, yard, line = false, className }: { pins: MapPin[]; yard?: { lat: number; lng: number; label: string } | null; /** Join the pins in order, for a route. */ line?: boolean; className?: string }) {
  const points = [...pins, ...(yard ? [yard] : [])];
  if (points.length === 0) {
    return <div className={`grid aspect-[16/10] place-items-center rounded-lg border border-dashed border-white/10 text-[13px] text-slate-500 ${className ?? ""}`}>No stops with a map pin to show.</div>;
  }
  const { z, ox, oy } = fitView(points);
  const max = 2 ** z;
  const tiles: { x: number; y: number }[] = [];
  for (let tx = Math.floor(ox / TILE); tx <= Math.floor((ox + W) / TILE); tx++)
    for (let ty = Math.floor(oy / TILE); ty <= Math.floor((oy + H) / TILE); ty++) if (ty >= 0 && ty < max) tiles.push({ x: tx, y: ty });
  const at = (p: { lat: number; lng: number }) => {
    const q = project(p.lat, p.lng, z);
    return { x: q.x - ox, y: q.y - oy };
  };
  const pct = (v: number, of: number) => `${(v / of) * 100}%`;
  const path = line ? [...(yard ? [at(yard)] : []), ...pins.map(at), ...(yard ? [at(yard)] : [])] : [];

  return (
    <div className={className}>
      <div className="relative w-full overflow-hidden rounded-lg border border-white/[0.08] bg-[#1b2233]" style={{ aspectRatio: `${W} / ${H}` }} role="img" aria-label={`Map with ${pins.length} stop${pins.length === 1 ? "" : "s"}`}>
        {tiles.map((t) => (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            key={`${t.x}:${t.y}`}
            src={`https://tile.openstreetmap.org/${z}/${((t.x % max) + max) % max}/${t.y}.png`}
            alt=""
            loading="lazy"
            decoding="async"
            referrerPolicy="origin"
            draggable={false}
            className="absolute max-w-none select-none"
            style={{ left: pct(t.x * TILE - ox, W), top: pct(t.y * TILE - oy, H), width: pct(TILE, W), height: pct(TILE, H) }}
          />
        ))}
        {path.length > 1 && (
          <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="pointer-events-none absolute inset-0 h-full w-full">
            <polyline points={path.map((p) => `${p.x},${p.y}`).join(" ")} fill="none" stroke="#1d4ed8" strokeWidth="3" strokeOpacity="0.75" strokeLinejoin="round" strokeDasharray="1 0" vectorEffect="non-scaling-stroke" />
          </svg>
        )}
        {yard && (
          <span title={`Yard: ${yard.label}`} className="absolute grid h-6 w-6 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-sm border-2 border-white bg-slate-900 text-[10px] font-bold text-white shadow" style={{ left: pct(at(yard).x, W), top: pct(at(yard).y, H) }}>
            Y
          </span>
        )}
        {pins.map((p, i) => {
          const q = at(p);
          const cls = `absolute grid h-6 min-w-6 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border-2 border-white px-1 text-[11px] font-bold text-white shadow-md ${p.dim ? "opacity-50" : ""}`;
          const style = { left: pct(q.x, W), top: pct(q.y, H), backgroundColor: p.color };
          return p.href ? (
            <a key={i} href={p.href} title={p.title} className={cls} style={style}>{p.label}</a>
          ) : (
            <span key={i} title={p.title} className={cls} style={style}>{p.label}</span>
          );
        })}
      </div>
      <p className="mt-1 text-right text-[10.5px] text-slate-500">
        Map © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer" className="underline">OpenStreetMap</a> contributors
      </p>
    </div>
  );
}
