import { seasonalMonths } from "@/lib/content/seasonal";

export type Season = "winter" | "spring" | "summer" | "fall";

/** The month (1 to 12) in the Ottawa Valley right now, whatever clock the server runs on. */
export function torontoMonth(now: Date = new Date()): number {
  const text = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Toronto", month: "numeric" }).format(now);
  const month = Number.parseInt(text, 10);
  return month >= 1 && month <= 12 ? month : now.getUTCMonth() + 1;
}

/**
 * The season the site is in. It comes from the same month table the seasonal
 * planner uses (lib/content/seasonal.ts), so the home scene and the planner
 * never disagree.
 */
export function seasonFor(now: Date = new Date()): Season {
  const month = torontoMonth(now);
  return seasonalMonths.find((m) => m.month === month)?.season ?? "winter";
}

/** Weather icons from lib/weather.ts that mean snow is falling now. */
const SNOW_ICONS = new Set(["snow", "heavy-snow"]);

type TownNow = { icon?: string | null };

/**
 * True only when the weather feed (/api/site/weather) says it is snowing now
 * in at least one town we serve. No report, or an odd one, means no snow.
 */
export function isSnowingNow(report: unknown): boolean {
  if (!report || typeof report !== "object") return false;
  const weather = (report as { weather?: unknown }).weather;
  if (!weather || typeof weather !== "object") return false;
  const towns = (weather as { towns?: unknown }).towns;
  if (!Array.isArray(towns)) return false;
  return towns.some((t) => t && typeof t === "object" && SNOW_ICONS.has(String((t as TownNow).icon ?? "")));
}
