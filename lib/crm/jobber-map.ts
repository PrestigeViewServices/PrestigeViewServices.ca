import { formatPhone, formatPostalCode, normalizeEmail } from "./phone";

/**
 * PURE helpers for the one-way Jobber import: which fields to ask Jobber for,
 * how to build a query that only uses fields Jobber's schema really has, and
 * how to turn a Jobber record into CRM fields. No database, no network, so
 * all of it is unit tested.
 *
 * Why the query is built from Jobber's own schema: this code was written
 * without access to a Jobber account, and one unknown field name makes
 * GraphQL reject the whole query. So the importer first asks Jobber what
 * fields each type has (introspection) and drops anything from the wish
 * lists below that is not there.
 */

export const JOBBER_KINDS = [
  "client",
  "property",
  "product",
  "quote",
  "job",
  "visit",
  "invoice",
  "request",
] as const;
export type JobberKind = (typeof JOBBER_KINDS)[number];

export const JOBBER_KIND_LABEL: Record<JobberKind, string> = {
  client: "Clients",
  property: "Properties",
  product: "Products and services",
  quote: "Quotes",
  job: "Jobs",
  visit: "Visits",
  invoice: "Invoices",
  request: "Requests",
};

/** Root query field per kind. First name that exists in Jobber's schema wins. */
export const ROOT_CANDIDATES: Record<JobberKind, string[]> = {
  client: ["clients"],
  property: ["properties"],
  product: ["productOrServices", "productsAndServices", "products"],
  quote: ["quotes"],
  job: ["jobs"],
  visit: ["visits"],
  invoice: ["invoices"],
  request: ["requests"],
};

/** A wish list: `true` = a plain value, an object = a nested record or list. */
export type Want = { [field: string]: true | Want };

const ADDRESS: Want = {
  street: true,
  street1: true,
  street2: true,
  city: true,
  province: true,
  postalCode: true,
  country: true,
  latitude: true,
  longitude: true,
  coordinates: { latitude: true, longitude: true, latitudeString: true, longitudeString: true },
};

const LINE_ITEMS: Want = {
  nodes: {
    id: true,
    name: true,
    description: true,
    quantity: true,
    unitPrice: true,
    unitCost: true,
    totalPrice: true,
    totalCost: true,
    taxable: true,
    category: true,
  },
};

const AMOUNTS: Want = {
  subtotal: true,
  total: true,
  discountAmount: true,
  depositAmount: true,
  taxAmount: true,
  nonTaxAmount: true,
  invoiceBalance: true,
  paymentsTotal: true,
  tipsTotal: true,
};

const REF: Want = { id: true };

export const KIND_WANT: Record<JobberKind, Want> = {
  client: {
    id: true,
    firstName: true,
    lastName: true,
    companyName: true,
    name: true,
    title: true,
    isCompany: true,
    isLead: true,
    isArchived: true,
    balance: true,
    createdAt: true,
    updatedAt: true,
    jobberWebUri: true,
    emails: { id: true, address: true, description: true, primary: true },
    phones: { id: true, number: true, description: true, primary: true, smsAllowed: true },
    billingAddress: ADDRESS,
    tags: { nodes: { id: true, label: true } },
    clientProperties: { nodes: REF },
    properties: { id: true, nodes: REF },
    sourceAttribution: { sourceText: true, source: true },
  },
  property: {
    id: true,
    name: true,
    isBillingAddress: true,
    jobberWebUri: true,
    address: ADDRESS,
    client: REF,
  },
  product: {
    id: true,
    name: true,
    description: true,
    category: true,
    defaultUnitCost: true,
    internalUnitCost: true,
    markup: true,
    taxable: true,
    visible: true,
    durationMinutes: true,
  },
  quote: {
    id: true,
    quoteNumber: true,
    title: true,
    quoteStatus: true,
    message: true,
    createdAt: true,
    updatedAt: true,
    sentAt: true,
    transitionedAt: true,
    jobberWebUri: true,
    client: REF,
    property: REF,
    amounts: AMOUNTS,
    lineItems: LINE_ITEMS,
  },
  job: {
    id: true,
    jobNumber: true,
    title: true,
    jobStatus: true,
    jobType: true,
    billingType: true,
    instructions: true,
    startAt: true,
    endAt: true,
    completedAt: true,
    createdAt: true,
    updatedAt: true,
    total: true,
    jobberWebUri: true,
    client: REF,
    property: REF,
    quote: REF,
    lineItems: LINE_ITEMS,
    visitSchedule: { recurrenceSchedule: { friendly: true, calendarRule: true } },
  },
  visit: {
    id: true,
    title: true,
    instructions: true,
    visitStatus: true,
    isComplete: true,
    allDay: true,
    startAt: true,
    endAt: true,
    completedAt: true,
    createdAt: true,
    client: REF,
    property: REF,
    job: REF,
    invoice: REF,
    assignedUsers: { nodes: { id: true, name: { full: true } } },
  },
  invoice: {
    id: true,
    invoiceNumber: true,
    subject: true,
    message: true,
    invoiceStatus: true,
    issuedDate: true,
    dueDate: true,
    receivedDate: true,
    createdAt: true,
    updatedAt: true,
    total: true,
    jobberWebUri: true,
    client: REF,
    amounts: AMOUNTS,
    lineItems: LINE_ITEMS,
    jobs: { nodes: REF },
    paymentRecords: { nodes: { id: true, amount: true, entryDate: true, adjustmentType: true, paymentType: true } },
  },
  request: {
    id: true,
    title: true,
    requestStatus: true,
    source: true,
    createdAt: true,
    updatedAt: true,
    jobberWebUri: true,
    client: REF,
    property: REF,
    assessment: { startAt: true, instructions: true },
  },
};

/** Used when Jobber refuses introspection: only fields the site already relies on. */
export const SAFE_SELECTION: Partial<Record<JobberKind, string>> = {
  client:
    "{ nodes { id firstName lastName emails { address primary } phones { number primary } } pageInfo { hasNextPage endCursor } }",
  invoice:
    "{ nodes { id subject invoiceStatus total issuedDate client { id } } pageInfo { hasNextPage endCursor } }",
};

// ---- Building a query from Jobber's schema ---------------------------------

export type GqlTypeRef = { kind: string; name: string | null; ofType?: GqlTypeRef | null };
export type GqlField = { name: string; args: { name: string }[]; type: GqlTypeRef };
/** Type name -> its fields, as returned by introspection. */
export type GqlTypeMap = Record<string, GqlField[]>;

export const INTROSPECT_FIELDS =
  "fields { name args { name } type { kind name ofType { kind name ofType { kind name ofType { kind name ofType { kind name } } } } } }";

/** Strips the NON_NULL / LIST wrappers off a type reference. */
export function unwrapType(t: GqlTypeRef | null | undefined): { kind: string; name: string } | null {
  let cur = t;
  for (let i = 0; cur && i < 8; i++) {
    if (cur.kind !== "NON_NULL" && cur.kind !== "LIST") {
      return cur.name ? { kind: cur.kind, name: cur.name } : null;
    }
    cur = cur.ofType;
  }
  return null;
}

const isLeaf = (kind: string) => kind === "SCALAR" || kind === "ENUM";
const isComposite = (kind: string) => kind === "OBJECT" || kind === "INTERFACE";

/**
 * Types the wish list reaches that are not in the map yet. The importer
 * introspects these, then asks again, until nothing is missing.
 */
export function missingTypes(typeName: string, want: Want, map: GqlTypeMap): string[] {
  const out = new Set<string>();
  const walk = (name: string, w: Want) => {
    const fields = map[name];
    if (!fields) {
      out.add(name);
      return;
    }
    for (const [key, sub] of Object.entries(w)) {
      if (sub === true) continue;
      const f = fields.find((x) => x.name === key);
      const t = f && unwrapType(f.type);
      if (t && isComposite(t.kind)) walk(t.name, sub);
    }
  };
  walk(typeName, want);
  return [...out];
}

/**
 * The selection set for `typeName`: every wished-for field that exists with
 * the right shape. Lists that take a `first` argument get `first: nestedFirst`.
 * Returns "" when nothing matched.
 */
export function buildSelection(
  typeName: string,
  want: Want,
  map: GqlTypeMap,
  nestedFirst = 15
): string {
  const fields = map[typeName];
  if (!fields) return "";
  const parts: string[] = [];
  for (const [key, sub] of Object.entries(want)) {
    const f = fields.find((x) => x.name === key);
    const t = f && unwrapType(f.type);
    if (!f || !t) continue;
    if (sub === true) {
      if (isLeaf(t.kind)) parts.push(key);
      continue;
    }
    if (!isComposite(t.kind)) continue;
    const inner = buildSelection(t.name, sub, map, nestedFirst);
    if (!inner) continue;
    const args = f.args.some((a) => a.name === "first") ? `(first: ${nestedFirst})` : "";
    parts.push(`${key}${args} ${inner}`);
  }
  return parts.length ? `{ ${parts.join(" ")} }` : "";
}

export type RootPlan = {
  kind: JobberKind;
  rootField: string;
  /** e.g. "ClientConnection" */
  connectionType: string;
  /** e.g. "Client" */
  nodeType: string | null;
  paged: boolean;
};

/** Finds the root field for a kind in Jobber's Query type. */
export function planRoot(kind: JobberKind, map: GqlTypeMap): RootPlan | null {
  const query = map.Query;
  if (!query) return null;
  for (const name of ROOT_CANDIDATES[kind]) {
    const f = query.find((x) => x.name === name);
    const t = f && unwrapType(f.type);
    if (!f || !t || !isComposite(t.kind)) continue;
    const nodes = map[t.name]?.find((x) => x.name === "nodes");
    return {
      kind,
      rootField: name,
      connectionType: t.name,
      nodeType: (nodes && unwrapType(nodes.type)?.name) ?? null,
      paged: f.args.some((a) => a.name === "after"),
    };
  }
  return null;
}

const PAGE_INFO: Want = { hasNextPage: true, endCursor: true };

/** The full paged query for one kind, or null when the schema has no usable root. */
export function buildKindQuery(kind: JobberKind, map: GqlTypeMap): string | null {
  const plan = planRoot(kind, map);
  if (!plan) return null;
  const selection = buildSelection(
    plan.connectionType,
    { nodes: KIND_WANT[kind], pageInfo: PAGE_INFO },
    map
  );
  if (!selection || !selection.includes("nodes")) return null;
  return plan.paged
    ? `query CrmImport($first: Int!, $after: String) { ${plan.rootField}(first: $first, after: $after) ${selection} }`
    : `query CrmImport($first: Int!) { ${plan.rootField}(first: $first) ${selection} }`;
}

/** Fallback query without introspection. */
export function safeKindQuery(kind: JobberKind): string | null {
  const sel = SAFE_SELECTION[kind];
  if (!sel) return null;
  return `query CrmImport($first: Int!, $after: String) { ${ROOT_CANDIDATES[kind][0]}(first: $first, after: $after) ${sel} }`;
}

// ---- Jobber record -> CRM fields -------------------------------------------

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => (v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : {});
const str = (v: unknown): string => (typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "");
const orNull = (v: unknown): string | null => str(v) || null;

/** Jobber lists come as a plain array or as `{ nodes: [...] }`. */
export function listOf(v: unknown): Obj[] {
  if (Array.isArray(v)) return v.map(obj);
  const nodes = obj(v).nodes;
  return Array.isArray(nodes) ? nodes.map(obj) : [];
}

/** Dollars (number or numeric string) to integer cents. Null when absent. */
export function toCents(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : Number.parseFloat(String(v));
  return Number.isFinite(n) ? Math.round(n * 100) : null;
}

function num(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : Number.parseFloat(String(v));
  return Number.isFinite(n) ? n : null;
}

export type MappedAddress = {
  street: string | null;
  street2: string | null;
  city: string | null;
  region: string | null;
  postalCode: string | null;
  country: string | null;
  lat: number | null;
  lng: number | null;
};

export function mapJobberAddress(raw: unknown): MappedAddress {
  const a = obj(raw);
  const c = obj(a.coordinates);
  const lat = num(a.latitude) ?? num(c.latitude) ?? num(c.latitudeString);
  const lng = num(a.longitude) ?? num(c.longitude) ?? num(c.longitudeString);
  const ok = lat !== null && lng !== null && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && !(lat === 0 && lng === 0);
  const pc = str(a.postalCode);
  return {
    street: orNull(a.street1) ?? orNull(a.street),
    street2: orNull(a.street2),
    city: orNull(a.city),
    region: orNull(a.province),
    postalCode: pc ? formatPostalCode(pc) : null,
    country: orNull(a.country),
    lat: ok ? lat : null,
    lng: ok ? lng : null,
  };
}

export type MappedClient = {
  jobberId: string;
  kind: "residential" | "commercial";
  firstName: string;
  lastName: string | null;
  companyName: string | null;
  email: string | null;
  phone: string | null;
  /** Texting was allowed on the primary phone in Jobber. */
  smsAllowed: boolean;
  extraEmails: { value: string; label: string | null }[];
  extraPhones: { value: string; label: string | null; smsOk: boolean }[];
  billing: MappedAddress;
  tags: string[];
  leadSource: string | null;
  isLead: boolean;
  isArchived: boolean;
  propertyIds: string[];
};

export function mapJobberClient(raw: unknown): MappedClient | null {
  const c = obj(raw);
  const jobberId = str(c.id);
  if (!jobberId) return null;

  const emails = listOf(c.emails)
    .map((e) => ({ value: normalizeEmail(str(e.address)), label: orNull(e.description), primary: e.primary === true }))
    .filter((e): e is { value: string; label: string | null; primary: boolean } => !!e.value);
  const phones = listOf(c.phones)
    .map((p) => ({
      value: str(p.number),
      label: orNull(p.description),
      primary: p.primary === true,
      smsOk: p.smsAllowed !== false,
      smsAllowed: p.smsAllowed === true,
    }))
    .filter((p) => !!p.value);
  const primaryEmail = emails.find((e) => e.primary) ?? emails[0] ?? null;
  const primaryPhone = phones.find((p) => p.primary) ?? phones[0] ?? null;

  const companyName = orNull(c.companyName);
  const first = str(c.firstName);
  const last = str(c.lastName);
  const isCompany = c.isCompany === true || (!first && !last && !!companyName);
  const source = obj(c.sourceAttribution);

  return {
    jobberId,
    kind: isCompany ? "commercial" : "residential",
    firstName: first || companyName || str(c.name) || "Unnamed",
    lastName: last || null,
    companyName,
    email: primaryEmail?.value ?? null,
    phone: primaryPhone ? formatPhone(primaryPhone.value) : null,
    smsAllowed: primaryPhone?.smsAllowed ?? false,
    extraEmails: emails
      .filter((e) => e !== primaryEmail)
      .map((e) => ({ value: e.value, label: e.label })),
    extraPhones: phones
      .filter((p) => p !== primaryPhone)
      .map((p) => ({ value: formatPhone(p.value), label: p.label, smsOk: p.smsOk })),
    billing: mapJobberAddress(c.billingAddress),
    tags: listOf(c.tags)
      .map((t) => str(t.label))
      .filter(Boolean),
    leadSource: orNull(source.sourceText) ?? orNull(source.source),
    isLead: c.isLead === true,
    isArchived: c.isArchived === true,
    propertyIds: [...listOf(c.clientProperties), ...listOf(c.properties)]
      .map((p) => str(p.id))
      .filter(Boolean),
  };
}

export type MappedProperty = MappedAddress & {
  jobberId: string;
  clientJobberId: string | null;
  label: string | null;
};

export function mapJobberProperty(raw: unknown): MappedProperty | null {
  const p = obj(raw);
  const jobberId = str(p.id);
  if (!jobberId) return null;
  return {
    jobberId,
    clientJobberId: orNull(obj(p.client).id),
    label: orNull(p.name),
    ...mapJobberAddress(p.address),
  };
}

/** The Jobber client a staged record belongs to (null for products and bare clients). */
export function clientIdOf(kind: JobberKind, raw: unknown): string | null {
  const r = obj(raw);
  if (kind === "client") return orNull(r.id);
  return orNull(obj(r.client).id);
}

export type WorkSummary = {
  kind: JobberKind;
  jobberId: string;
  number: string | null;
  title: string;
  status: string | null;
  /** ISO date-time, the most meaningful date for the record. */
  date: string | null;
  totalCents: number | null;
  balanceCents: number | null;
  propertyJobberId: string | null;
  url: string | null;
};

/** One display row for a staged quote, job, visit or invoice. */
export function summarizeWork(kind: JobberKind, raw: unknown): WorkSummary | null {
  const r = obj(raw);
  const jobberId = str(r.id);
  if (!jobberId) return null;
  const amounts = obj(r.amounts);
  const status =
    orNull(r.quoteStatus) ?? orNull(r.jobStatus) ?? orNull(r.visitStatus) ?? orNull(r.invoiceStatus) ??
    (kind === "visit" && r.isComplete === true ? "completed" : null);
  const date =
    kind === "visit"
      ? orNull(r.startAt) ?? orNull(r.completedAt)
      : kind === "job"
        ? orNull(r.startAt) ?? orNull(r.createdAt)
        : kind === "invoice"
          ? orNull(r.issuedDate) ?? orNull(r.createdAt)
          : orNull(r.sentAt) ?? orNull(r.createdAt);
  return {
    kind,
    jobberId,
    number: orNull(r.quoteNumber) ?? orNull(r.jobNumber) ?? orNull(r.invoiceNumber),
    title: str(r.title) || str(r.subject) || str(r.name) || JOBBER_KIND_LABEL[kind].replace(/s$/, ""),
    status: status ? status.toLowerCase().replace(/_/g, " ") : null,
    date,
    totalCents: toCents(amounts.total) ?? toCents(r.total),
    balanceCents: toCents(amounts.invoiceBalance),
    propertyJobberId: orNull(obj(r.property).id),
    url: orNull(r.jobberWebUri),
  };
}

// ---- Jobber work records -> CRM fields (quotes, jobs, visits, invoices) ------
//
// Used by the transfer that turns the staged copies into real CRM records.
// The rules that keep it safe live here, in one tested place:
//   * a status Jobber invents later maps to the most cautious CRM status
//   * money comes over in whole cents and never goes negative
//   * days and times are the business's (Toronto), not UTC

const TZ = "America/Toronto";

/** An ISO date or date-time as a Toronto "YYYY-MM-DD". Null when it cannot be read. */
export function jobberDay(v: unknown): string | null {
  const s = str(v);
  if (!s) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" });
}

/** The Toronto clock time of an ISO date-time as "HH:MM". */
export function jobberClock(v: unknown): string | null {
  const s = str(v);
  if (!s || /^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return null;
  const t = d.toLocaleTimeString("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hour12: false });
  return /^\d{2}:\d{2}$/.test(t) ? t : null;
}

export function jobberDate(v: unknown): Date | null {
  const s = str(v);
  if (!s) return null;
  // A bare day means that day in Toronto, so noon UTC keeps it on the same day there.
  const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(s) ? `${s}T12:00:00Z` : s);
  return Number.isNaN(d.getTime()) ? null : d;
}

const statusOf = (v: unknown) => str(v).toLowerCase().replace(/[\s-]+/g, "_");
const wholeNumber = (v: unknown): number | null => {
  const s = str(v);
  if (!/^\d{1,8}$/.test(s)) return null;
  const n = Number.parseInt(s, 10);
  return n > 0 ? n : null;
};
const cents = (v: unknown) => Math.max(0, toCents(v) ?? 0);
const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n) : s);

export type MappedLine = {
  name: string;
  description: string | null;
  qtyHundredths: number;
  unitPriceCents: number;
  unitCostCents: number;
  taxable: boolean;
};

/** Line items, in Jobber's order. A line with no unit price takes it from its total. */
export function mapJobberLines(raw: unknown): MappedLine[] {
  const out: MappedLine[] = [];
  for (const l of listOf(raw)) {
    const name = clip(str(l.name) || str(l.description).split("\n")[0] || "Item", 200);
    const qty = num(l.quantity);
    const qtyHundredths = qty !== null && qty > 0 ? Math.round(qty * 100) : 100;
    const total = toCents(l.totalPrice);
    let unit = toCents(l.unitPrice);
    if (unit === null && total !== null) unit = Math.round((total * 100) / qtyHundredths);
    out.push({
      name,
      description: orNull(l.description) && str(l.description) !== name ? clip(str(l.description), 2000) : null,
      qtyHundredths,
      unitPriceCents: Math.max(0, unit ?? 0),
      unitCostCents: cents(l.unitCost),
      taxable: l.taxable !== false,
    });
  }
  return out;
}

export const linesSubtotal = (lines: MappedLine[]) =>
  lines.reduce((s, l) => s + Math.round((l.qtyHundredths * l.unitPriceCents) / 100), 0);

/**
 * A record Jobber priced without listing any items still needs one line here,
 * or the CRM would show (and invoice) $0 for it. The line carries the price
 * before tax and is taxed only when Jobber charged tax on the record.
 */
export function linesOrOne(lines: MappedLine[], subtotalCents: number, taxCents: number): MappedLine[] {
  if (lines.length || subtotalCents <= 0) return lines;
  return [{
    name: "As priced in Jobber",
    description: "Jobber held one price for this with no items listed.",
    qtyHundredths: 100,
    unitPriceCents: subtotalCents,
    unitCostCents: 0,
    taxable: taxCents > 0,
  }];
}

type Money = { subtotalCents: number; discountCents: number; taxCents: number; totalCents: number };

/** Jobber's own totals when it gives them, otherwise worked out from the lines. */
function moneyOf(r: Obj, lines: MappedLine[]): Money {
  const a = obj(r.amounts);
  const fromLines = linesSubtotal(lines);
  const subtotal = toCents(a.subtotal) ?? (lines.length ? fromLines : toCents(a.total) ?? toCents(r.total) ?? 0);
  const discount = cents(a.discountAmount);
  const total = toCents(a.total) ?? toCents(r.total) ?? Math.max(0, subtotal - discount);
  const tax = toCents(a.taxAmount) ?? Math.max(0, total - Math.max(0, subtotal - discount));
  return { subtotalCents: Math.max(0, subtotal), discountCents: discount, taxCents: Math.max(0, tax), totalCents: Math.max(0, total) };
}

export type MappedQuote = Money & {
  jobberId: string;
  clientJobberId: string | null;
  propertyJobberId: string | null;
  number: number | null;
  title: string;
  /** A CRM quote status. Anything unknown is a draft, so it is never treated as sent. */
  status: "draft" | "sent" | "changes_requested" | "approved" | "converted" | "archived";
  message: string | null;
  depositCents: number;
  lines: MappedLine[];
  sentAt: Date | null;
  approvedAt: Date | null;
  convertedAt: Date | null;
  archivedAt: Date | null;
  createdAt: Date | null;
};

export function mapJobberQuote(raw: unknown): MappedQuote | null {
  const r = obj(raw);
  const jobberId = str(r.id);
  if (!jobberId) return null;
  const s = statusOf(r.quoteStatus);
  const status: MappedQuote["status"] =
    s === "awaiting_response" ? "sent"
    : s === "changes_requested" ? "changes_requested"
    : s === "approved" ? "approved"
    : s === "converted" ? "converted"
    : s === "archived" ? "archived"
    : "draft";
  const lines = mapJobberLines(r.lineItems);
  const number = wholeNumber(r.quoteNumber);
  const created = jobberDate(r.createdAt);
  const moved = jobberDate(r.transitionedAt) ?? jobberDate(r.updatedAt) ?? created;
  const won = status === "approved" || status === "converted";
  const quoteMoney = moneyOf(r, lines);
  return {
    jobberId,
    clientJobberId: orNull(obj(r.client).id),
    propertyJobberId: orNull(obj(r.property).id),
    number,
    title: clip(str(r.title) || lines[0]?.name || (number ? `Quote #${number}` : "Quote"), 200),
    status,
    message: orNull(r.message),
    depositCents: cents(obj(r.amounts).depositAmount),
    lines: linesOrOne(lines, quoteMoney.subtotalCents, quoteMoney.taxCents),
    ...quoteMoney,
    sentAt: jobberDate(r.sentAt) ?? (status === "draft" ? null : created),
    approvedAt: won ? moved : null,
    convertedAt: status === "converted" ? moved : null,
    archivedAt: status === "archived" ? moved : null,
    createdAt: created,
  };
}

export type MappedJob = {
  jobberId: string;
  clientJobberId: string | null;
  propertyJobberId: string | null;
  quoteJobberId: string | null;
  number: number | null;
  title: string;
  status: "active" | "completed";
  /** True when Jobber ran it as a repeating job. It comes over as one job with its visits; see `repeats`. */
  recurring: boolean;
  /** Jobber's own words for the repeat, e.g. "Weekly on Tuesdays". */
  repeats: string | null;
  billing: "per_visit" | "fixed";
  instructions: string | null;
  startDate: string | null;
  endDate: string | null;
  completedAt: Date | null;
  createdAt: Date | null;
  lines: MappedLine[];
  subtotalCents: number;
  taxCents: number;
  totalCents: number;
};

export function mapJobberJob(raw: unknown): MappedJob | null {
  const r = obj(raw);
  const jobberId = str(r.id);
  if (!jobberId) return null;
  const s = statusOf(r.jobStatus);
  const lines = mapJobberLines(r.lineItems);
  const number = wholeNumber(r.jobNumber);
  const recurring = /recurr/.test(statusOf(r.jobType));
  const completedAt = jobberDate(r.completedAt);
  // Jobber archives a job when it is closed. A one-off job with a finish time is done too.
  const closed = s === "archived" || (!!completedAt && !recurring);
  const subtotal = lines.length ? linesSubtotal(lines) : cents(r.total);
  const total = toCents(r.total) ?? subtotal;
  const rule = obj(obj(r.visitSchedule).recurrenceSchedule);
  return {
    jobberId,
    clientJobberId: orNull(obj(r.client).id),
    propertyJobberId: orNull(obj(r.property).id),
    quoteJobberId: orNull(obj(r.quote).id),
    number,
    title: clip(str(r.title) || lines[0]?.name || (number ? `Job #${number}` : "Job"), 200),
    status: closed ? "completed" : "active",
    recurring,
    repeats: recurring ? orNull(rule.friendly) ?? "Repeating job" : null,
    billing: /fixed/.test(statusOf(r.billingType)) ? "fixed" : "per_visit",
    instructions: orNull(r.instructions),
    startDate: jobberDay(r.startAt),
    endDate: jobberDay(r.endAt),
    completedAt: closed ? completedAt ?? jobberDate(r.endAt) ?? jobberDate(r.updatedAt) : null,
    createdAt: jobberDate(r.createdAt),
    lines: linesOrOne(lines, Math.max(0, subtotal), Math.max(0, total - subtotal)),
    subtotalCents: Math.max(0, subtotal),
    taxCents: Math.max(0, total - subtotal),
    totalCents: Math.max(0, total),
  };
}

export type MappedVisit = {
  jobberId: string;
  clientJobberId: string | null;
  propertyJobberId: string | null;
  jobJobberId: string | null;
  invoiceJobberId: string | null;
  title: string | null;
  instructions: string | null;
  status: "scheduled" | "completed";
  /** Toronto day. Null = not on the calendar yet. */
  date: string | null;
  windowStart: string | null;
  windowEnd: string | null;
  completedAt: Date | null;
  /** Who Jobber had on it, for the office note. */
  assigned: string[];
};

export function mapJobberVisit(raw: unknown): MappedVisit | null {
  const r = obj(raw);
  const jobberId = str(r.id);
  if (!jobberId) return null;
  const done = r.isComplete === true || /complete/.test(statusOf(r.visitStatus)) || !!orNull(r.completedAt);
  const allDay = r.allDay === true;
  const completedAt = done ? jobberDate(r.completedAt) ?? jobberDate(r.endAt) ?? jobberDate(r.startAt) : null;
  return {
    jobberId,
    clientJobberId: orNull(obj(r.client).id),
    propertyJobberId: orNull(obj(r.property).id),
    jobJobberId: orNull(obj(r.job).id),
    invoiceJobberId: orNull(obj(r.invoice).id),
    title: orNull(r.title) ? clip(str(r.title), 200) : null,
    instructions: orNull(r.instructions),
    status: done ? "completed" : "scheduled",
    date: jobberDay(r.startAt) ?? (done ? jobberDay(r.completedAt) : null),
    windowStart: allDay ? null : jobberClock(r.startAt),
    windowEnd: allDay ? null : jobberClock(r.endAt),
    completedAt,
    assigned: listOf(r.assignedUsers).map((u) => str(obj(u.name).full) || str(u.name)).filter(Boolean).slice(0, 12),
  };
}

export type MappedInvoice = {
  jobberId: string;
  clientJobberId: string | null;
  jobJobberIds: string[];
  number: number | null;
  title: string;
  status: "draft" | "sent" | "partial" | "paid" | "void";
  voidReason: string | null;
  issueDate: string | null;
  dueDate: string | null;
  message: string | null;
  lines: MappedLine[];
  subtotalCents: number;
  taxCents: number;
  totalCents: number;
  /** Never more than the total: tips and overpayments stay in Jobber's records. */
  paidCents: number;
  sentAt: Date | null;
  paidAt: Date | null;
  createdAt: Date | null;
};

export function mapJobberInvoice(raw: unknown): MappedInvoice | null {
  const r = obj(raw);
  const jobberId = str(r.id);
  if (!jobberId) return null;
  const s = statusOf(r.invoiceStatus);
  const a = obj(r.amounts);
  const lines = mapJobberLines(r.lineItems);
  const money = moneyOf(r, lines);
  const total = money.totalCents;
  const balance = toCents(a.invoiceBalance);
  const payments = toCents(a.paymentsTotal);
  const saysPaid = s === "paid";
  let paid = payments ?? (balance !== null ? total - balance : saysPaid ? total : 0);
  if (saysPaid && balance === null && payments === null) paid = total;
  paid = Math.min(total, Math.max(0, paid));
  const bad = /bad_debt/.test(s);
  const status: MappedInvoice["status"] =
    s === "draft" || s === ""
      ? "draft"
      : /void/.test(s) || bad
        ? "void"
        : saysPaid || (total > 0 && paid >= total)
          ? "paid"
          : paid > 0
            ? "partial"
            : "sent";
  const number = wholeNumber(r.invoiceNumber);
  const created = jobberDate(r.createdAt);
  const issued = jobberDate(r.issuedDate);
  return {
    jobberId,
    clientJobberId: orNull(obj(r.client).id),
    jobJobberIds: listOf(r.jobs).map((j) => str(j.id)).filter(Boolean),
    number,
    title: clip(str(r.subject) || lines[0]?.name || (number ? `Invoice #${number}` : "Invoice"), 200),
    status,
    voidReason: bad ? "Marked as bad debt in Jobber" : status === "void" ? "Voided in Jobber" : null,
    issueDate: jobberDay(r.issuedDate) ?? (status === "draft" ? null : jobberDay(r.createdAt)),
    dueDate: jobberDay(r.dueDate),
    message: orNull(r.message),
    lines: linesOrOne(lines, Math.max(0, money.subtotalCents - money.discountCents), money.taxCents),
    subtotalCents: Math.max(0, money.subtotalCents - money.discountCents),
    taxCents: money.taxCents,
    totalCents: total,
    paidCents: status === "void" || status === "draft" ? Math.min(paid, total) : status === "paid" ? Math.max(paid, total) : paid,
    sentAt: status === "draft" ? null : issued ?? created,
    paidAt: status === "paid" ? jobberDate(r.receivedDate) ?? jobberDate(r.updatedAt) ?? issued ?? created : null,
    createdAt: created,
  };
}

export type MappedRequest = {
  jobberId: string;
  clientJobberId: string | null;
  propertyJobberId: string | null;
  title: string;
  /** A CRM request status. Unknown ones are archived so they never show as new work to chase. */
  status: "new" | "assessment_scheduled" | "quoted" | "converted" | "archived";
  details: string | null;
  assessmentAt: Date | null;
  createdAt: Date | null;
};

export function mapJobberRequest(raw: unknown): MappedRequest | null {
  const r = obj(raw);
  const jobberId = str(r.id);
  if (!jobberId) return null;
  const s = statusOf(r.requestStatus);
  const assessment = obj(r.assessment);
  const status: MappedRequest["status"] =
    s === "new" || s === "today" || s === "upcoming" || s === "overdue" || s === "unscheduled"
      ? orNull(assessment.startAt) ? "assessment_scheduled" : "new"
      : s === "assessment_completed" ? "assessment_scheduled"
      : s === "converted" ? "converted"
      : "archived";
  return {
    jobberId,
    clientJobberId: orNull(obj(r.client).id),
    propertyJobberId: orNull(obj(r.property).id),
    title: clip(str(r.title) || "Request", 200),
    status,
    details: orNull(assessment.instructions),
    assessmentAt: jobberDate(assessment.startAt),
    createdAt: jobberDate(r.createdAt),
  };
}
