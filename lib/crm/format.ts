/** Display helpers shared by CRM pages. PURE. Business timezone is America/Toronto. */

export const CRM_TZ = "America/Toronto";

export function money(cents: number | null | undefined): string {
  if (cents === null || cents === undefined) return "";
  return new Intl.NumberFormat("en-CA", { style: "currency", currency: "CAD" }).format(cents / 100);
}

/** "Dec 4, 2026" in the business timezone. Accepts a Date or an ISO string. */
export function day(value: Date | string | null | undefined): string {
  if (!value) return "";
  const d = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("en-CA", { timeZone: CRM_TZ, month: "short", day: "numeric", year: "numeric" });
}

/** "Dec 4, 2:15 p.m." in the business timezone. */
export function dayTime(value: Date | string | null | undefined): string {
  if (!value) return "";
  const d = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString("en-CA", { timeZone: CRM_TZ, month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

/** "3 minutes ago", "yesterday", else the date. */
export function ago(value: Date | string, now: Date = new Date()): string {
  const d = typeof value === "string" ? new Date(value) : value;
  const mins = Math.round((now.getTime() - d.getTime()) / 60_000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  if (days === 1) return "yesterday";
  if (days < 7) return `${days} days ago`;
  return day(d);
}

export function oneLineAddress(p: { streetAddress: string; street2?: string | null; city: string }): string {
  return [p.street2 ? `${p.street2}-${p.streetAddress}` : p.streetAddress, p.city].filter(Boolean).join(", ");
}

export function mapsLink(p: { streetAddress: string; city: string; region?: string | null; lat?: number | null; lng?: number | null }): string {
  const q = p.lat != null && p.lng != null ? `${p.lat},${p.lng}` : `${p.streetAddress}, ${p.city}, ${p.region ?? "ON"}`;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`;
}
