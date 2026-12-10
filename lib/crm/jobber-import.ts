import type { Prisma, PrismaClient } from "@prisma/client";
import { JOBBER_API, JOBBER_API_VERSION, getJobberAccessToken } from "@/lib/jobber";
import { JOBBER_ACTOR, describeChanges, logCrm } from "./activity";
import { copyJobberProducts } from "./catalog";
import { clientName } from "./client-shared";
import { syncPrimaryMethods } from "./clients";
import { geocodeLocal } from "./geocode";
import { applyNumberOptOut } from "./opt-out";
import {
  INTROSPECT_FIELDS,
  JOBBER_KINDS,
  JOBBER_KIND_LABEL,
  KIND_WANT,
  buildKindQuery,
  clientIdOf,
  mapJobberClient,
  mapJobberProperty,
  missingTypes,
  planRoot,
  safeKindQuery,
  type GqlTypeMap,
  type JobberKind,
} from "./jobber-map";
import { WORK_BUILDERS, builtJobberIds, cancelVanishedVisits, prepareNumbers, type WorkKind, type WorkModules } from "./jobber-work";
import { normalizeEmail, normalizePhone, phoneDigits } from "./phone";
import { torontoDay } from "./quote-shared";
import { getSetting, moduleSources, setSetting } from "./settings";

/**
 * One-way import: Jobber -> CRM. Never writes to Jobber.
 *
 * It runs as a series of short steps so it fits inside a serverless request
 * and can be resumed by anyone (the Settings page button, or the daily cron):
 *
 *   1. fetch clients, properties   -> raw copies in JobberRecord
 *   2. build / refresh Customer and Property rows from those copies
 *   3. fetch products, quotes, jobs, visits, invoices, requests -> JobberRecord
 *   4. build / refresh the catalog, requests, quotes, jobs, invoices (with
 *      what was paid on them) and visits from those copies (jobber-work.ts),
 *      so the business can run from here and Jobber can be closed
 *
 * Everything is an upsert keyed on Jobber's id, so re-running it changes
 * nothing that has not changed in Jobber. Progress lives in CrmSetting
 * "jobber.import" so a step that dies simply repeats its last page.
 */

type Db = PrismaClient;

export type JobberQueryResult = {
  data?: Record<string, unknown>;
  errors?: { message: string }[];
  extensions?: {
    cost?: {
      requestedQueryCost?: number;
      actualQueryCost?: number;
      throttleStatus?: { currentlyAvailable?: number; restoreRate?: number };
    };
  };
};
/** Sends one GraphQL request. Injected in tests. */
export type JobberQueryFn = (
  query: string,
  variables: Record<string, unknown>
) => Promise<JobberQueryResult>;

type BuildWhat = "client" | "property" | "product" | WorkKind;
type Stage =
  | { t: "fetch"; kind: JobberKind }
  | { t: "build"; what: BuildWhat };

const STAGES: Stage[] = [
  { t: "fetch", kind: "client" },
  { t: "fetch", kind: "property" },
  { t: "build", what: "client" },
  { t: "build", what: "property" },
  { t: "fetch", kind: "product" },
  { t: "fetch", kind: "quote" },
  { t: "fetch", kind: "job" },
  { t: "fetch", kind: "visit" },
  { t: "fetch", kind: "invoice" },
  // New stages are only ever added at the end, so a run that was part-way
  // through when this code went live carries on from the right place.
  { t: "fetch", kind: "request" },
  { t: "build", what: "product" },
  { t: "build", what: "request" },
  { t: "build", what: "quote" },
  { t: "build", what: "job" },
  { t: "build", what: "invoice" },
  { t: "build", what: "visit" },
];

/** What each build stage is called on the screen, and the key its counts go under. */
const BUILD_LABEL: Record<BuildWhat, { noun: string; key: string }> = {
  client: { noun: "clients", key: "clients" },
  property: { noun: "properties", key: "properties" },
  product: { noun: "the catalog", key: "catalog" },
  request: { noun: "requests", key: "requests" },
  quote: { noun: "quotes", key: "quotes" },
  job: { noun: "jobs", key: "jobs" },
  invoice: { noun: "invoices and payments", key: "invoices" },
  visit: { noun: "visits", key: "visits" },
};

export type ImportCounts = Record<string, { seen?: number; created?: number; updated?: number; skipped?: number }>;

export type ImportState = {
  runId: string;
  status: "running" | "done" | "failed";
  stage: number;
  cursor: string | null;
  pageSize: number;
  counts: ImportCounts;
  warnings: string[];
  startedAt: string;
  finishedAt?: string;
  error?: string;
  /** Failed steps in a row. Three ends the run. */
  strikes?: number;
  /** Kinds this run read from Jobber from first page to last. */
  fetched?: string[];
};

export type ImportStatus = {
  state: ImportState | null;
  /** What it is doing right now, in plain English. */
  label: string;
  /** 0 to 100. */
  percent: number;
};

const STATE_KEY = "jobber.import";
const SCHEMA_KEY = "jobber.schema";
const LEASE_KEY = "jobber.import.lease";
/** Waits between Jobber requests. Tests set these to zero. */
export const importTiming = { throttleWaitMs: 4000, idleWaitMs: 600 };
const sleep = (ms: number) => (ms > 0 ? new Promise((r) => setTimeout(r, ms)) : Promise.resolve());

function describe(state: ImportState | null): ImportStatus {
  if (!state) return { state, label: "Never run", percent: 0 };
  if (state.status === "done") return { state, label: "Finished", percent: 100 };
  if (state.status === "failed") return { state, label: `Stopped: ${state.error ?? "unknown error"}`, percent: 0 };
  const s = STAGES[state.stage];
  const label = !s
    ? "Finishing"
    : s.t === "fetch"
      ? `Reading ${JOBBER_KIND_LABEL[s.kind].toLowerCase()} from Jobber`
      : `Saving ${BUILD_LABEL[s.what].noun} in the CRM`;
  return { state, label, percent: Math.round((state.stage / STAGES.length) * 100) };
}

export async function jobberImportStatus(db: Db): Promise<ImportStatus> {
  return describe(await getSetting<ImportState | null>(db, STATE_KEY, null));
}

// ---- Lease: one stepper at a time -------------------------------------------

/**
 * Claims a short lease so the button and the cron never run the same step
 * twice at once. Returns false when someone else holds it.
 */
export async function claimLease(db: Db, key: string, ttlMs: number): Promise<boolean> {
  const stale = new Date(Date.now() - ttlMs);
  try {
    await db.crmSetting.create({ data: { key, value: { held: true } } });
    return true;
  } catch {
    const res = await db.crmSetting.updateMany({
      where: { key, updatedAt: { lt: stale } },
      data: { value: { held: true }, updatedAt: new Date() },
    });
    return res.count === 1;
  }
}

export async function releaseLease(db: Db, key: string): Promise<void> {
  try {
    await db.crmSetting.updateMany({ where: { key }, data: { updatedAt: new Date(0) } });
  } catch {
    // The lease expires on its own.
  }
}

// ---- Talking to Jobber -------------------------------------------------------

export function liveJobberQuery(token: string, fetchImpl: typeof fetch = fetch): JobberQueryFn {
  return async (query, variables) => {
    const res = await fetchImpl(JOBBER_API, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
        "X-JOBBER-GRAPHQL-VERSION": JOBBER_API_VERSION,
      },
      body: JSON.stringify({ query, variables }),
    });
    if (res.status === 429) return { errors: [{ message: "THROTTLED" }] };
    if (!res.ok) throw new Error(`Jobber answered ${res.status}`);
    return (await res.json()) as JobberQueryResult;
  };
}

const isThrottle = (msg: string) => /throttl|rate limit|too many/i.test(msg);
const isCost = (msg: string) => /cost|complex|too large|exceed/i.test(msg);

/** Jobber's field list per type, cached for a week. Null when Jobber will not say. */
async function loadSchema(db: Db, query: JobberQueryFn, warnings: string[]): Promise<GqlTypeMap | null> {
  const cached = await getSetting<{ at: string; map: GqlTypeMap } | null>(db, SCHEMA_KEY, null);
  if (cached && Date.now() - new Date(cached.at).getTime() < 7 * 86_400_000) return cached.map;

  const map: GqlTypeMap = {};
  const fetchTypes = async (names: string[]) => {
    const body = names
      .map((n, i) => `t${i}: __type(name: ${JSON.stringify(n)}) { name ${INTROSPECT_FIELDS} }`)
      .join(" ");
    const res = await query(`query CrmSchema { ${body} }`, {});
    if (res.errors?.length || !res.data) throw new Error(res.errors?.[0]?.message ?? "no data");
    names.forEach((n, i) => {
      const t = res.data?.[`t${i}`] as { fields?: GqlTypeMap[string] | null } | null;
      // An unknown type comes back null: record it as empty so it is not asked for again.
      map[n] = t?.fields ?? [];
    });
  };

  try {
    await fetchTypes(["Query"]);
    for (let round = 0; round < 6; round++) {
      const need = new Set<string>();
      for (const kind of JOBBER_KINDS) {
        const plan = planRoot(kind, map);
        if (!plan) continue;
        if (!map[plan.connectionType]) need.add(plan.connectionType);
        else if (plan.nodeType) {
          for (const n of missingTypes(plan.nodeType, KIND_WANT[kind], map)) need.add(n);
        }
        if (!map.PageInfo) need.add("PageInfo");
      }
      if (!need.size) break;
      await fetchTypes([...need].slice(0, 25));
    }
    await setSetting(db, SCHEMA_KEY, { at: new Date().toISOString(), map }, "Jobber import");
    return map;
  } catch (err) {
    warnings.push(
      `Jobber would not describe its fields (${String(err).slice(0, 120)}), so only the basic client and invoice fields were read.`
    );
    return null;
  }
}

function pushWarning(state: ImportState, msg: string) {
  if (state.warnings.length < 40 && !state.warnings.includes(msg)) state.warnings.push(msg);
}

function bump(state: ImportState, key: string, field: "seen" | "created" | "updated" | "skipped", by = 1) {
  const c = (state.counts[key] ??= {});
  c[field] = (c[field] ?? 0) + by;
}

// ---- Stage: fetch one kind ---------------------------------------------------

/** Fetches ONE page. Returns true when this kind is finished. */
async function fetchPage(
  db: Db,
  state: ImportState,
  kind: JobberKind,
  schema: GqlTypeMap | null,
  query: JobberQueryFn
): Promise<boolean> {
  const gql = (schema && buildKindQuery(kind, schema)) || safeKindQuery(kind);
  if (!gql) {
    pushWarning(state, `${JOBBER_KIND_LABEL[kind]} were skipped: Jobber's API did not offer them to this connection.`);
    return true;
  }

  let res: JobberQueryResult | null = null;
  for (let attempt = 0; attempt < 4; attempt++) {
    res = await query(gql, { first: state.pageSize, after: state.cursor });
    const msg = res.errors?.[0]?.message ?? "";
    if (!msg) break;
    if (isThrottle(msg)) {
      await sleep(importTiming.throttleWaitMs);
    } else if (isCost(msg) && state.pageSize > 5) {
      state.pageSize = Math.max(5, Math.floor(state.pageSize / 2));
    } else {
      // A field Jobber rejected despite the schema check: do not loop on it.
      pushWarning(state, `${JOBBER_KIND_LABEL[kind]} were skipped: Jobber said "${msg.slice(0, 140)}".`);
      return true;
    }
    res = null;
  }
  if (!res?.data) {
    throw new Error(`Jobber kept refusing the ${JOBBER_KIND_LABEL[kind].toLowerCase()} request. Try again in a minute.`);
  }

  const conn = (Object.values(res.data)[0] ?? {}) as {
    nodes?: unknown[];
    pageInfo?: { hasNextPage?: boolean; endCursor?: string | null };
  };
  const nodes = Array.isArray(conn.nodes) ? conn.nodes : [];
  for (const node of nodes) {
    const jobberId = String((node as { id?: unknown })?.id ?? "");
    if (!jobberId) continue;
    const data = node as Prisma.InputJsonValue;
    const clientJobberId = clientIdOf(kind, node);
    await db.jobberRecord.upsert({
      where: { kind_jobberId: { kind, jobberId } },
      create: { kind, jobberId, clientJobberId, data },
      // Keep a client link learned from the client record when the node has none.
      update: { data, ...(clientJobberId ? { clientJobberId } : {}) },
    });
    bump(state, kind, "seen");
  }

  // Leave room in Jobber's cost-based throttle before the next page.
  const cost = res.extensions?.cost;
  const available = cost?.throttleStatus?.currentlyAvailable;
  const used = cost?.actualQueryCost ?? cost?.requestedQueryCost;
  if (available !== undefined && used !== undefined && available < used * 2) {
    const rate = cost?.throttleStatus?.restoreRate || 500;
    await sleep(Math.min(8000, Math.ceil(((used * 2 - available) / rate) * 1000)));
  } else if (available === undefined) {
    await sleep(importTiming.idleWaitMs);
  }

  const next = conn.pageInfo?.hasNextPage ? conn.pageInfo.endCursor ?? null : null;
  if (!next || next === state.cursor) {
    state.fetched = [...new Set([...(state.fetched ?? []), kind])];
    return true;
  }
  state.cursor = next;
  return false;
}

// ---- Stage: build CRM clients -----------------------------------------------

const CLIENT_LOG_LABELS = {
  kind: "Type",
  firstName: "First name",
  lastName: "Last name",
  companyName: "Company",
  email: "Email",
  phone: "Phone",
  billingStreet: "Billing street",
  billingCity: "Billing town",
  billingPostalCode: "Billing postal code",
  status: "Status",
} as const;

export async function buildClient(db: Db, state: ImportState, raw: unknown, clientsOnCrm: boolean) {
  const m = mapJobberClient(raw);
  if (!m) return;

  // Properties that did not name their client get linked from the client's own list.
  if (m.propertyIds.length) {
    await db.jobberRecord.updateMany({
      where: { kind: "property", jobberId: { in: m.propertyIds }, clientJobberId: null },
      data: { clientJobberId: m.jobberId },
    });
  }

  let existing = await db.customer.findUnique({ where: { jobberClientId: m.jobberId } });
  if (!existing && m.email) {
    // Same person already in the CRM (website lead, earlier CSV): link, do not duplicate.
    existing = await db.customer.findFirst({
      where: { jobberClientId: null, email: { equals: m.email, mode: "insensitive" } },
    });
  }

  const owned = {
    kind: m.kind,
    firstName: m.firstName,
    lastName: m.lastName,
    companyName: m.companyName,
    email: m.email,
    phone: m.phone,
    billingStreet: m.billing.street,
    billingStreet2: m.billing.street2,
    billingCity: m.billing.city,
    billingRegion: m.billing.region,
    billingPostalCode: m.billing.postalCode,
  };
  const consent =
    m.smsAllowed && m.phone
      ? {
          smsConsent: "granted",
          smsConsentAt: new Date(),
          smsConsentSource: "Imported from Jobber (texting was allowed there)",
        }
      : {};

  let customerId: string;
  if (!existing) {
    const created = await db.customer.create({
      data: {
        ...owned,
        jobberClientId: m.jobberId,
        status: m.isArchived ? "archived" : m.isLead ? "lead" : "active",
        archivedAt: m.isArchived ? new Date() : null,
        tags: m.tags,
        leadSource: m.leadSource,
        ...consent,
      },
    });
    customerId = created.id;
    bump(state, "clients", "created");
    await logCrm(db, JOBBER_ACTOR, { entityType: "Customer", entityId: customerId }, "imported", `Imported ${clientName(created)} from Jobber`);
  } else {
    customerId = existing.id;
    if (clientsOnCrm) {
      // The CRM owns clients now: only remember the link.
      if (!existing.jobberClientId) {
        await db.customer.update({ where: { id: customerId }, data: { jobberClientId: m.jobberId } });
      }
      bump(state, "clients", "skipped");
      return;
    }
    const status =
      m.isArchived && existing.status !== "archived"
        ? "archived"
        : !m.isLead && !m.isArchived && existing.status === "lead"
          ? "active"
          : existing.status;
    const tags = [...existing.tags];
    for (const t of m.tags) {
      if (!tags.some((x) => x.toLowerCase() === t.toLowerCase())) tags.push(t);
    }
    const next = {
      ...owned,
      status,
      archivedAt: status === "archived" ? existing.archivedAt ?? new Date() : existing.archivedAt,
      tags,
      leadSource: existing.leadSource ?? m.leadSource,
      jobberClientId: m.jobberId,
      ...(existing.smsConsent === "unknown" ? consent : {}),
    };
    const changes = describeChanges(existing as unknown as Record<string, unknown>, next, CLIENT_LOG_LABELS);
    const tagsChanged = tags.length !== existing.tags.length;
    const linked = !existing.jobberClientId;
    const consentChanged = existing.smsConsent === "unknown" && "smsConsent" in consent;
    if (changes.length || tagsChanged || linked || consentChanged || existing.billingStreet2 !== next.billingStreet2 || existing.billingRegion !== next.billingRegion) {
      await db.customer.update({ where: { id: customerId }, data: next });
      bump(state, "clients", "updated");
      if (changes.length || linked) {
        await logCrm(
          db,
          JOBBER_ACTOR,
          { entityType: "Customer", entityId: customerId },
          linked ? "linked" : "updated",
          linked ? `Linked to the Jobber client${changes.length ? `; ${changes.join("; ")}` : ""}` : changes.join("; ")
        );
      }
    }
  }

  await syncPrimaryMethods(db, customerId);
  // Jobber's extra phones and emails: replace only the rows the import owns.
  const extras = [
    ...m.extraEmails.map((e) => ({ kind: "email", value: e.value, normalized: normalizeEmail(e.value), label: e.label, smsOk: true })),
    ...m.extraPhones.map((p) => ({
      kind: "phone",
      value: p.value,
      normalized: normalizePhone(p.value) ?? (phoneDigits(p.value) || null),
      label: p.label,
      smsOk: p.smsOk,
    })),
  ].filter((e): e is typeof e & { normalized: string } => !!e.normalized);
  const current = await db.crmContactMethod.findMany({ where: { customerId, contactId: null } });
  const mine = current.filter((c) => c.source === "jobber" && !c.isPrimary);
  const sig = (k: string, n: string) => `${k}:${n}`;
  const wanted = new Map(extras.map((e) => [sig(e.kind, e.normalized), e]));
  const gone = mine.filter((c) => !wanted.has(sig(c.kind, c.normalized)));
  if (gone.length) await db.crmContactMethod.deleteMany({ where: { id: { in: gone.map((g) => g.id) } } });
  const have = new Set(current.map((c) => sig(c.kind, c.normalized)));
  const add = [...wanted.values()].filter((e) => !have.has(sig(e.kind, e.normalized)));
  if (add.length) {
    await db.crmContactMethod.createMany({
      data: add.map((e) => ({ customerId, kind: e.kind, value: e.value, normalized: e.normalized, label: e.label, smsOk: e.smsOk, source: "jobber" })),
    });
  }
  // A number that replied STOP here wins over "texting allowed" in Jobber.
  await applyNumberOptOut(db, customerId, [], JOBBER_ACTOR);
}

// ---- Stage: build CRM properties --------------------------------------------

export async function buildProperty(
  db: Db,
  state: ImportState,
  record: { data: unknown; clientJobberId: string | null },
  clientsOnCrm: boolean
) {
  const m = mapJobberProperty(record.data);
  if (!m) return;
  const clientJobberId = m.clientJobberId ?? record.clientJobberId;
  if (!m.street) {
    bump(state, "properties", "skipped");
    pushWarning(state, "Some Jobber properties have no street address and were left out.");
    return;
  }
  const customer = clientJobberId
    ? await db.customer.findUnique({ where: { jobberClientId: clientJobberId }, select: { id: true } })
    : null;
  if (!customer) {
    bump(state, "properties", "skipped");
    pushWarning(state, "Some Jobber properties could not be matched to a client and were left out.");
    return;
  }

  let existing = await db.property.findUnique({ where: { jobberPropertyId: m.jobberId } });
  if (!existing) {
    existing = await db.property.findFirst({
      where: {
        customerId: customer.id,
        jobberPropertyId: null,
        streetAddress: { equals: m.street, mode: "insensitive" },
      },
    });
  }
  const city = m.city ?? "";
  const address = {
    streetAddress: m.street,
    street2: m.street2,
    city,
    region: m.region ?? "ON",
    postalCode: m.postalCode,
  };
  const jobberPin = m.lat !== null && m.lng !== null ? { lat: m.lat, lng: m.lng, geocodeSource: "jobber" } : null;

  if (!existing) {
    const local = jobberPin ? null : await geocodeLocal(db, { streetAddress: m.street, city });
    const created = await db.property.create({
      data: {
        customerId: customer.id,
        jobberPropertyId: m.jobberId,
        label: m.label,
        ...address,
        ...(jobberPin ?? (local ? { ...local, geocodeSource: "local" } : {})),
      },
    });
    bump(state, "properties", "created");
    await logCrm(db, JOBBER_ACTOR, { entityType: "Property", entityId: created.id }, "imported", `Imported property ${m.street}${city ? `, ${city}` : ""} from Jobber`);
    return;
  }

  if (clientsOnCrm) {
    if (!existing.jobberPropertyId) {
      await db.property.update({ where: { id: existing.id }, data: { jobberPropertyId: m.jobberId } });
    }
    bump(state, "properties", "skipped");
    return;
  }
  const next: Record<string, unknown> = { ...address, jobberPropertyId: m.jobberId };
  if (existing.customerId !== customer.id) next.customerId = customer.id;
  // A pin placed by hand always wins. Otherwise Jobber's, otherwise the local table.
  if (existing.geocodeSource !== "manual") {
    if (jobberPin) Object.assign(next, jobberPin);
    else if (existing.lat === null || existing.streetAddress !== m.street || existing.city !== city) {
      const local = await geocodeLocal(db, { streetAddress: m.street, city });
      if (local) Object.assign(next, { ...local, geocodeSource: "local" });
    }
  }
  const before = existing as unknown as Record<string, unknown>;
  const dirty = Object.keys(next).some((k) => before[k] !== next[k]);
  if (!dirty) return;
  await db.property.update({ where: { id: existing.id }, data: next });
  bump(state, "properties", "updated");
  const changes = describeChanges(before, next, { streetAddress: "Street", street2: "Line 2", city: "Town", postalCode: "Postal code" });
  if (changes.length) {
    await logCrm(db, JOBBER_ACTOR, { entityType: "Property", entityId: existing.id }, "updated", changes.join("; "));
  }
}

/** Builds one batch of staged records. Returns true when the stage is finished. */
async function buildBatch(db: Db, state: ImportState, what: BuildWhat, on: WorkModules & { clients: boolean }) {
  const key = BUILD_LABEL[what].key;
  if (what === "product") {
    // Prices already edited here are never overwritten: only items not copied yet are added.
    const r = await copyJobberProducts(db, JOBBER_ACTOR);
    if (r.added) bump(state, key, "created", r.added);
    if (r.skipped) bump(state, key, "skipped", r.skipped);
    return true;
  }
  const work = what === "client" || what === "property" ? null : what;
  if (work && !state.cursor) await prepareNumbers(db, work);
  const rows = await db.jobberRecord.findMany({
    where: { kind: what },
    orderBy: { id: "asc" },
    take: 40,
    ...(state.cursor ? { cursor: { id: state.cursor }, skip: 1 } : {}),
    select: { id: true, data: true, clientJobberId: true },
  });
  for (const row of rows) {
    try {
      if (what === "client") await buildClient(db, state, row.data, on.clients);
      else if (what === "property") await buildProperty(db, state, row, on.clients);
      else if (work) {
        const out = await WORK_BUILDERS[work](db, row.data, on);
        if (out === "created" || out === "updated") bump(state, key, out);
        else if (out !== "same") {
          bump(state, key, "skipped");
          pushWarning(state, `Some Jobber ${BUILD_LABEL[what].noun.split(" ")[0]} ${out.skipped}.`);
        }
      }
    } catch (err) {
      bump(state, key, "skipped");
      pushWarning(state, `One ${what} could not be saved: ${String(err).slice(0, 140)}`);
    }
  }
  if (rows.length < 40) {
    // Visits removed in Jobber leave the schedule here, but only when this run
    // read every visit Jobber has and Jobs is still Jobber's to decide.
    if (what === "visit" && !on.jobs && state.fetched?.includes("visit")) {
      const gone = await cancelVanishedVisits(db, new Date(state.startedAt), torontoDay());
      if (gone) {
        bump(state, key, "updated", gone);
        pushWarning(state, `${gone} upcoming visit${gone === 1 ? " was" : "s were"} removed in Jobber and taken off the schedule here.`);
      }
    }
    return true;
  }
  state.cursor = rows[rows.length - 1].id;
  return false;
}

// ---- Runner -------------------------------------------------------------------

/** Starts a fresh run (or returns the one already running). */
export async function startJobberImport(db: Db, startedBy: string): Promise<ImportStatus> {
  const current = await getSetting<ImportState | null>(db, STATE_KEY, null);
  if (current?.status === "running") return describe(current);
  const run = await db.crmSyncRun.create({ data: { source: "jobber", startedBy } });
  const state: ImportState = {
    runId: run.id,
    status: "running",
    stage: 0,
    cursor: null,
    pageSize: 20,
    counts: {},
    warnings: [],
    startedAt: new Date().toISOString(),
  };
  await setSetting(db, STATE_KEY, state, startedBy);
  return describe(state);
}

async function finish(db: Db, state: ImportState, error?: string) {
  state.status = error ? "failed" : "done";
  state.error = error;
  state.finishedAt = new Date().toISOString();
  await setSetting(db, STATE_KEY, state, "Jobber import");
  await db.crmSyncRun
    .update({
      where: { id: state.runId },
      data: {
        status: state.status,
        finishedAt: new Date(),
        counts: state.counts as Prisma.InputJsonValue,
        warnings: state.warnings as Prisma.InputJsonValue,
        error: error ?? null,
      },
    })
    .catch(() => undefined);
}

/**
 * Advances the running import for up to `budgetMs`, then returns. Call it
 * again until `state.status` is "done". Safe to call when nothing is running.
 */
export async function stepJobberImport(
  db: Db,
  opts: { budgetMs?: number; query?: JobberQueryFn } = {}
): Promise<ImportStatus> {
  const deadline = Date.now() + (opts.budgetMs ?? 20_000);
  let state = await getSetting<ImportState | null>(db, STATE_KEY, null);
  if (!state || state.status !== "running") return describe(state);
  if (!(await claimLease(db, LEASE_KEY, 90_000))) return describe(state);

  try {
    let query = opts.query;
    if (!query) {
      const token = await getJobberAccessToken(db);
      if (!token) {
        await finish(db, state, "Jobber is not connected. Connect it under Integrations, then run the import again.");
        return describe(state);
      }
      query = liveJobberQuery(token);
    }
    const schema = await loadSchema(db, query, state.warnings);
    const sources = await moduleSources(db);
    const on = {
      clients: sources.clients === "crm",
      requests: sources.requests === "crm",
      quotes: sources.quotes === "crm",
      jobs: sources.jobs === "crm",
      invoices: sources.invoices === "crm",
    };

    while (state.stage < STAGES.length && Date.now() < deadline) {
      const stage = STAGES[state.stage];
      const finished =
        stage.t === "fetch"
          ? await fetchPage(db, state, stage.kind, schema, query)
          : await buildBatch(db, state, stage.what, on);
      if (finished) {
        state.stage += 1;
        state.cursor = null;
        state.pageSize = 20;
      }
      state.strikes = 0;
      await setSetting(db, STATE_KEY, state, "Jobber import");
    }
    if (state.stage >= STAGES.length) await finish(db, state);
  } catch (err) {
    // Keep the position: the next call repeats this page. Three strikes ends the run.
    state.strikes = (state.strikes ?? 0) + 1;
    if (state.strikes >= 3) await finish(db, state, String(err instanceof Error ? err.message : err).slice(0, 300));
    else await setSetting(db, STATE_KEY, state, "Jobber import");
  } finally {
    await releaseLease(db, LEASE_KEY);
  }
  state = await getSetting<ImportState | null>(db, STATE_KEY, state);
  return describe(state);
}

/** Stops a stuck run so a new one can be started. Staged data is kept. */
export async function cancelJobberImport(db: Db): Promise<void> {
  const state = await getSetting<ImportState | null>(db, STATE_KEY, null);
  if (state?.status === "running") await finish(db, state, "Stopped by the owner");
}

/** For the daily cron: start a run if the last one finished over 20 hours ago, then step. */
export async function cronJobberImport(db: Db, budgetMs: number): Promise<ImportStatus> {
  const token = await getJobberAccessToken(db);
  if (!token) return describe(null);
  const state = await getSetting<ImportState | null>(db, STATE_KEY, null);
  // Never the first run: the owner starts that one, on purpose, from Settings.
  if (!state) return describe(null);
  if (state.status !== "running") {
    const last = new Date(state.finishedAt ?? state.startedAt).getTime();
    if (Date.now() - last < 20 * 3_600_000) return describe(state);
    await startJobberImport(db, "Daily schedule");
  }
  return stepJobberImport(db, { budgetMs });
}

/**
 * Staged quotes, jobs, visits and invoices for one client, newest first.
 * Records that have been brought over as real CRM records are left out, so
 * nothing is listed (or counted as owing) twice.
 */
export async function stagedWorkFor(db: Db, jobberClientId: string | null) {
  if (!jobberClientId) return [];
  const rows = await db.jobberRecord.findMany({
    where: { clientJobberId: jobberClientId, kind: { in: ["quote", "job", "visit", "invoice"] } },
    orderBy: { updatedAt: "desc" },
    take: 400,
    select: { kind: true, jobberId: true, data: true },
  });
  const ids = (kind: string) => rows.filter((r) => r.kind === kind).map((r) => r.jobberId);
  const [quotes, jobs, visits, invoices] = await Promise.all(
    (["quote", "job", "visit", "invoice"] as const).map((k) => (ids(k).length ? builtJobberIds(db, k, ids(k)) : Promise.resolve(new Set<string>())))
  );
  const built: Record<string, Set<string>> = { quote: quotes, job: jobs, visit: visits, invoice: invoices };
  return rows.filter((r) => !built[r.kind]?.has(r.jobberId));
}
