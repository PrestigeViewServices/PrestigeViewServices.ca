/**
 * Phone and email normalisation for the CRM. PURE: safe in client components
 * and tests.
 *
 * Phones are stored two ways: `value` as the office typed it, and `normalized`
 * in E.164 (+16135550123) so search, de-duplication and inbound-text matching
 * all compare like with like. Numbers are assumed Canadian / US (NANP).
 */

/** Digits only. */
export function phoneDigits(raw: string | null | undefined): string {
  return (raw ?? "").replace(/\D/g, "");
}

/**
 * E.164 for a North American number, or null when it cannot be one.
 * Extensions ("x12", "ext. 12") are ignored for matching.
 */
export function normalizePhone(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const main = raw.split(/\s*(?:x|ext\.?|#)\s*\d+\s*$/i)[0];
  let d = phoneDigits(main);
  if (d.length === 11 && d.startsWith("1")) d = d.slice(1);
  if (d.length !== 10) return null;
  // Area code and exchange never start with 0 or 1.
  if (/^[01]/.test(d) || /^[01]/.test(d.slice(3))) return null;
  return `+1${d}`;
}

/** "613-555-0123" from anything normalisable; otherwise the input, trimmed. */
export function formatPhone(raw: string | null | undefined): string {
  const n = normalizePhone(raw);
  if (!n) return (raw ?? "").trim();
  const d = n.slice(2);
  return `${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6)}`;
}

export function normalizeEmail(raw: string | null | undefined): string | null {
  const e = (raw ?? "").trim().toLowerCase();
  if (!e) return null;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) ? e : null;
}

/** Canadian postal code as "K8A 1B2", or the trimmed input if it is not one. */
export function formatPostalCode(raw: string | null | undefined): string {
  const s = (raw ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (/^[A-Z]\d[A-Z]\d[A-Z]\d$/.test(s)) return `${s.slice(0, 3)} ${s.slice(3)}`;
  return (raw ?? "").trim();
}
