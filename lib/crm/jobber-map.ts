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
