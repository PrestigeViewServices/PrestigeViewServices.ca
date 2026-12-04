import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { phoneDigits } from "./phone";

/**
 * Client constants, validation and list-filter logic. PURE (type-only Prisma
 * import), so list pages, forms, CSV export and tests all share one copy.
 */

export const CLIENT_KINDS = ["residential", "commercial"] as const;
export type ClientKind = (typeof CLIENT_KINDS)[number];

export const CLIENT_STATUSES = ["lead", "active", "archived"] as const;
export type ClientStatus = (typeof CLIENT_STATUSES)[number];

export const SMS_CONSENTS = ["unknown", "granted", "revoked"] as const;
export type SmsConsent = (typeof SMS_CONSENTS)[number];

export const CONTACT_PREFS = ["email", "sms", "phone"] as const;

export const SMS_CONSENT_LABEL: Record<SmsConsent, string> = {
  unknown: "Not asked",
  granted: "Yes, can text",
  revoked: "No texts",
};

export const STATUS_LABEL: Record<ClientStatus, string> = {
  lead: "Lead",
  active: "Active",
  archived: "Archived",
};

/** Suggestions for the lead source box. Free text is still allowed. */
export const LEAD_SOURCES = [
  "Referral",
  "Google",
  "Facebook",
  "Door hanger",
  "Door to door",
  "Truck or yard sign",
  "Website",
  "Prestige Club",
  "Repeat client",
  "Other",
];

export type ClientNameParts = {
  kind?: string | null;
  firstName?: string | null;
  lastName?: string | null;
  companyName?: string | null;
};

/** Company name for commercial clients, person's name otherwise. */
export function clientName(c: ClientNameParts): string {
  const person = [c.firstName, c.lastName].filter(Boolean).join(" ").trim();
  const company = (c.companyName ?? "").trim();
  if (c.kind === "commercial" && company) return company;
  return person || company || "Unnamed client";
}

/** "lawn, Gate code ,  lawn" -> ["lawn", "Gate code"]. Max 20 tags of 30 chars. */
export function parseTags(raw: string | string[] | null | undefined): string[] {
  const parts = Array.isArray(raw) ? raw : (raw ?? "").split(/[,;\n]/);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const p of parts) {
    const t = p.trim().replace(/\s+/g, " ").slice(0, 30);
    const key = t.toLowerCase();
    if (!t || seen.has(key)) continue;
    seen.add(key);
    out.push(t);
    if (out.length === 20) break;
  }
  return out;
}

// ---- Validation --------------------------------------------------------------

const text = (max: number) => z.string().trim().max(max).optional().default("");

export const clientInputSchema = z
  .object({
    kind: z.enum(CLIENT_KINDS).default("residential"),
    firstName: text(60),
    lastName: text(60),
    companyName: text(120),
    email: z
      .string()
      .trim()
      .toLowerCase()
      .max(200)
      .optional()
      .default("")
      .refine((v) => !v || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), "That email address does not look right"),
    phone: text(40),
    status: z.enum(["lead", "active"]).default("active"),
    tags: text(700),
    leadSource: text(80),
    contactPref: z.enum(["", ...CONTACT_PREFS]).optional().default(""),
    emailMarketingOk: z.boolean().optional().default(true),
    billingStreet: text(200),
    billingStreet2: text(120),
    billingCity: text(80),
    billingRegion: text(40),
    billingPostalCode: text(20),
    notes: text(4000),
  })
  .refine((v) => v.firstName || v.companyName, {
    message: "Enter a first name or a company name",
    path: ["firstName"],
  })
  .refine((v) => !v.phone || phoneDigits(v.phone).length >= 10, {
    message: "Phone numbers need 10 digits",
    path: ["phone"],
  });
export type ClientInput = z.infer<typeof clientInputSchema>;

export const propertyInputSchema = z.object({
  label: text(60),
  streetAddress: z.string().trim().min(1, "Enter the street address").max(200),
  street2: text(120),
  city: z.string().trim().min(1, "Enter the town").max(80),
  region: z.string().trim().max(40).optional().default("ON"),
  postalCode: text(20),
  gateCode: text(60),
  petNotes: text(500),
  accessNotes: text(1500),
  notes: text(2000),
  lat: z.number().min(-90).max(90).nullable().optional().default(null),
  lng: z.number().min(-180).max(180).nullable().optional().default(null),
});
export type PropertyInput = z.infer<typeof propertyInputSchema>;

export const contactInputSchema = z
  .object({
    firstName: z.string().trim().min(1, "Enter a name").max(60),
    lastName: text(60),
    role: text(60),
    isBilling: z.boolean().optional().default(false),
    phone: text(40),
    email: z
      .string()
      .trim()
      .toLowerCase()
      .max(200)
      .optional()
      .default("")
      .refine((v) => !v || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), "That email address does not look right"),
  })
  .refine((v) => !v.phone || phoneDigits(v.phone).length >= 10, {
    message: "Phone numbers need 10 digits",
    path: ["phone"],
  });
export type ContactInput = z.infer<typeof contactInputSchema>;

// ---- List filters -------------------------------------------------------------

export const CLIENT_PAGE_SIZE = 50;

export type ClientFilters = {
  q: string;
  /** "current" = leads and active clients (everything not archived). */
  status: "current" | ClientStatus | "all";
  kind: "" | ClientKind;
  city: string;
  tag: string;
  source: string;
  consent: "" | SmsConsent;
  /** "nopin" = has a property with no map pin; "noprop" = no property at all. */
  flag: "" | "nopin" | "noprop" | "noemail" | "nophone";
  sort: "name" | "new" | "updated";
  page: number;
};

export const DEFAULT_CLIENT_FILTERS: ClientFilters = {
  q: "",
  status: "current",
  kind: "",
  city: "",
  tag: "",
  source: "",
  consent: "",
  flag: "",
  sort: "name",
  page: 1,
};

type Params = Record<string, string | string[] | undefined> | URLSearchParams;

function read(sp: Params, key: string): string {
  const v = sp instanceof URLSearchParams ? sp.get(key) : sp[key];
  return (Array.isArray(v) ? v[0] : v ?? "").toString().trim();
}

function oneOf<T extends string>(v: string, allowed: readonly T[], fallback: T): T {
  return (allowed as readonly string[]).includes(v) ? (v as T) : fallback;
}

export function parseClientFilters(sp: Params): ClientFilters {
  const page = Number.parseInt(read(sp, "page"), 10);
  return {
    q: read(sp, "q").slice(0, 100),
    status: oneOf(read(sp, "status"), ["current", ...CLIENT_STATUSES, "all"] as const, "current"),
    kind: oneOf(read(sp, "kind"), ["", ...CLIENT_KINDS] as const, ""),
    city: read(sp, "city").slice(0, 80),
    tag: read(sp, "tag").slice(0, 30),
    source: read(sp, "source").slice(0, 80),
    consent: oneOf(read(sp, "consent"), ["", ...SMS_CONSENTS] as const, ""),
    flag: oneOf(read(sp, "flag"), ["", "nopin", "noprop", "noemail", "nophone"] as const, ""),
    sort: oneOf(read(sp, "sort"), ["name", "new", "updated"] as const, "name"),
    page: Number.isFinite(page) && page > 0 ? Math.min(page, 10_000) : 1,
  };
}

/** Query string holding only the non-default filters (what a saved view stores). */
export function clientFiltersToQuery(
  f: ClientFilters,
  overrides: Partial<ClientFilters> = {}
): string {
  const merged = { ...f, ...overrides };
  const qs = new URLSearchParams();
  for (const key of Object.keys(DEFAULT_CLIENT_FILTERS) as (keyof ClientFilters)[]) {
    const v = merged[key];
    if (v !== DEFAULT_CLIENT_FILTERS[key] && v !== "") qs.set(key, String(v));
  }
  return qs.toString();
}

/** True when anything beyond the default list is applied (page and sort aside). */
export function hasActiveFilters(f: ClientFilters): boolean {
  return clientFiltersToQuery(f, { page: 1, sort: "name" }) !== "";
}

const contains = (v: string) => ({ contains: v, mode: "insensitive" as const });

/** Each word typed must match somewhere: name, company, email, phone, address or tag. */
function searchClauses(q: string): Prisma.CustomerWhereInput[] {
  return q
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 6)
    .map((word) => {
      const digits = phoneDigits(word);
      const or: Prisma.CustomerWhereInput[] = [
        { firstName: contains(word) },
        { lastName: contains(word) },
        { companyName: contains(word) },
        { email: contains(word) },
        { tags: { has: word } },
        {
          properties: {
            some: {
              OR: [
                { streetAddress: contains(word) },
                { city: contains(word) },
                { postalCode: contains(word) },
              ],
            },
          },
        },
        { contactMethods: { some: { kind: "email", normalized: contains(word) } } },
        {
          contacts: {
            some: { OR: [{ firstName: contains(word) }, { lastName: contains(word) }] },
          },
        },
      ];
      if (digits.length >= 3) {
        or.push({ phone: { contains: digits } });
        or.push({ contactMethods: { some: { kind: "phone", normalized: { contains: digits } } } });
      }
      return { OR: or };
    });
}

export function clientWhere(f: ClientFilters): Prisma.CustomerWhereInput {
  const and: Prisma.CustomerWhereInput[] = [];
  if (f.status === "current") and.push({ status: { not: "archived" } });
  else if (f.status !== "all") and.push({ status: f.status });
  if (f.kind) and.push({ kind: f.kind });
  if (f.city) and.push({ properties: { some: { city: { equals: f.city, mode: "insensitive" } } } });
  if (f.tag) and.push({ tags: { has: f.tag } });
  if (f.source) and.push({ leadSource: { equals: f.source, mode: "insensitive" } });
  if (f.consent) and.push({ smsConsent: f.consent });
  if (f.flag === "noprop") and.push({ properties: { none: {} } });
  if (f.flag === "nopin") and.push({ properties: { some: { lat: null, archivedAt: null } } });
  if (f.flag === "noemail") and.push({ OR: [{ email: null }, { email: "" }] });
  if (f.flag === "nophone") and.push({ OR: [{ phone: null }, { phone: "" }] });
  if (f.q) and.push(...searchClauses(f.q));
  return and.length ? { AND: and } : {};
}

export function clientOrderBy(
  f: ClientFilters
): Prisma.CustomerOrderByWithRelationInput[] {
  if (f.sort === "new") return [{ createdAt: "desc" }];
  if (f.sort === "updated") return [{ updatedAt: "desc" }];
  return [{ lastName: "asc" }, { firstName: "asc" }];
}
