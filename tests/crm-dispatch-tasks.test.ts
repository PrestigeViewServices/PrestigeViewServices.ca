import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { PrismaClient } from "@prisma/client";
import { verifyBridgeSignature, type BridgeConfig } from "../lib/dispatch-bridge";
import {
  TASK_VISIT_KEYS,
  appPeopleLabel,
  forbiddenKeys,
  moneyInValues,
  namesValue,
  stripMoney,
  syncDecision,
  visitToTaskPayload,
  type DecisionInput,
  type DispatchGate,
  type VisitForTask,
} from "../lib/crm/dispatch-tasks-shared";
import { pullDispatchStatus, syncVisitsToDispatch } from "../lib/crm/dispatch-tasks";

/**
 * Visits on the PVS Dispatch schedule: what is sent, when, and what comes
 * back. No database and no network: a stand-in database records every call,
 * and fetch is mocked. Every name, address and number is made up.
 */

const vector = JSON.parse(readFileSync(new URL("./fixtures/crm-bridge-vector.json", import.meta.url), "utf8")) as {
  allowed: Record<string, unknown>;
  forbidden: Record<string, unknown>[];
  money: { in: string; out: string }[];
};

const TODAY = "2027-05-03";
const CFG: BridgeConfig = { url: "https://dispatch.example", key: "pk_test_only", secret: "test-only-bridge-secret-0123456789abcdefghij" };
const ON: DispatchGate = { configured: true, switchOn: true, jobsOnCrm: true };

/* ---------- money and keys, against the shared vector ---------- */

test("stripMoney: every case in the shared vector", () => {
  for (const c of vector.money) assert.equal(stripMoney(c.in), c.out, JSON.stringify(c.in));
});

test("deep key scan: every forbidden body in the vector is caught, the allowed one is clean", () => {
  for (const body of vector.forbidden) assert.ok(forbiddenKeys(body).length > 0, JSON.stringify(body));
  assert.deepEqual(forbiddenKeys(vector.allowed), []);
  assert.deepEqual(forbiddenKeys({ visits: [{ extra: [[{ deep: { AmountDue: 1 } }]] }] }), ["visits[0].extra[0][0].deep.AmountDue"]);
});

/** A visit as the database would give it, with money, contact details and a gate code planted everywhere they could leak from. */
function visit(over: Partial<VisitForTask> & Record<string, unknown> = {}): VisitForTask {
  return {
    id: "visit_test_1",
    updatedAt: new Date("2027-05-01T14:00:00.123Z"),
    status: "scheduled",
    date: "2027-05-04",
    windowStart: "08:00",
    windowEnd: "10:00",
    durationMin: 45,
    title: "Spring cleanup $450",
    instructions: "Bag the clippings. Weekly mow $55/visit. Call 613-555-0123 or test@example.test. Gate code 4321",
    checklist: [{ label: "Blow off driveway", done: false }, { label: "Collect $20 cash", done: false }],
    job: { number: 1042 },
    customer: { firstName: "Jordan", lastName: "Sample", companyName: null, kind: "residential" },
    property: { streetAddress: "1 Example Rd", street2: null, city: "Testville", accessNotes: "Side gate by the shed", petNotes: "Friendly dog" },
    lines: [{ name: "Spring cleanup", description: "Beds and edges ($450)" }, { name: "Mulch install", description: null }],
    crew: { name: "North" },
    // Fields a careless caller might pass along. None may reach Dispatch.
    totalCents: 50_850,
    subtotalCents: 45_000,
    taxCents: 5_850,
    officeNote: "Owes $200 from last year",
    gateCode: "4321",
    phone: "613-555-0123",
    email: "test@example.test",
    assignees: [{ id: "3f0c1a52-9d4e-4b7a-8c11-0a1b2c3d4e5f", name: "Sam Lead", src: "dispatch" }],
    ...over,
  } as VisitForTask;
}

test("payload: only known keys, no money key or value, no phone, email, gate code or office note", () => {
  const t = visitToTaskPayload(visit(), "open", undefined, TODAY);
  const body = { action: "upsert", visits: [t] };
  assert.deepEqual(forbiddenKeys(body), []);
  assert.deepEqual(moneyInValues(body), []);
  for (const k of Object.keys(t)) assert.ok((TASK_VISIT_KEYS as readonly string[]).includes(k), k);
  const json = JSON.stringify(body);
  for (const leak of ["$", "450", "50850", "613-555-0123", "test@example.test", "4321", "Owes", "Sample\",\"people\":[\"3f0c"]) assert.ok(!json.includes(leak), leak);
  assert.equal(t.job_number, "1042");
  assert.equal(t.title, "Spring cleanup");
  assert.match(t.service, /^Spring cleanup: Beds and edges; Mulch install$/);
  assert.match(t.note, /Access: Side gate by the shed/);
  assert.match(t.note, /Pets: Friendly dog/);
  assert.match(t.note, /Checklist: Blow off driveway; Collect cash/);
  assert.match(t.note, /Gate code: ask the office/);
  assert.equal(t.address, "1 Example Rd, Testville");
  assert.equal(t.crew_label, "North");
});

test("payload: people are never sent; Dispatch gives the task its people in the app", () => {
  assert.deepEqual(visitToTaskPayload(visit(), "open", undefined, TODAY).people, []);
});

test("payload: the version is updatedAt in ms, so a repeat is identical and an edit is newer", () => {
  const a = visitToTaskPayload(visit(), "open", undefined, TODAY);
  const b = visitToTaskPayload(visit(), "open", undefined, TODAY);
  assert.equal(a.version, Date.parse("2027-05-01T14:00:00.123Z"));
  assert.deepEqual(a, b);
  const later = visitToTaskPayload(visit({ updatedAt: new Date("2027-05-01T14:05:00Z"), date: "2027-05-06" }), "open", undefined, TODAY);
  assert.ok(later.version > a.version);
  assert.equal(later.visit_id, a.visit_id, "a reschedule is the same visit, so the same task");
});

/* ---------- when to send ---------- */

const d = (over: Partial<DecisionInput> = {}): DecisionInput => ({ status: "scheduled", date: "2027-05-04", dispatchState: null, dispatchSentAt: null, ...over });

test("syncDecision: the gate (configured, switched on, Jobs on the CRM or Send to Dispatch pressed)", () => {
  assert.deepEqual(syncDecision(d(), { ...ON, configured: false }, TODAY), { send: "none", why: "not_configured" });
  assert.deepEqual(syncDecision(d(), { ...ON, switchOn: false }, TODAY), { send: "none", why: "switched_off" });
  assert.deepEqual(syncDecision(d(), { ...ON, jobsOnCrm: false }, TODAY), { send: "none", why: "not_sent" });
  assert.deepEqual(syncDecision(d({ dispatchSentAt: new Date() }), { ...ON, jobsOnCrm: false }, TODAY), { send: "open" });
  assert.deepEqual(syncDecision(d(), ON, TODAY), { send: "open" });
});

test("syncDecision: the window is yesterday to 14 days ahead", () => {
  assert.equal(syncDecision(d({ date: "2027-05-02" }), ON, TODAY).send, "open");
  assert.equal(syncDecision(d({ date: "2027-05-17" }), ON, TODAY).send, "open");
  assert.deepEqual(syncDecision(d({ date: "2027-05-01" }), ON, TODAY), { send: "none", why: "out_of_range" });
  assert.deepEqual(syncDecision(d({ date: "2027-05-18" }), ON, TODAY), { send: "none", why: "out_of_range" });
  assert.deepEqual(syncDecision(d({ date: "2027-05-18", dispatchState: "sent" }), ON, TODAY), { send: "closed", reason: "out_of_range" });
  assert.deepEqual(syncDecision(d({ date: null, dispatchState: "sent" }), ON, TODAY), { send: "closed", reason: "unscheduled" });
});

test("syncDecision: no people are needed; cancelled, finished or skipped here closes only what was sent", () => {
  assert.deepEqual(syncDecision(d(), ON, TODAY), { send: "open" }, "an unassigned visit still goes");
  for (const status of ["cancelled", "completed", "skipped"]) {
    assert.deepEqual(syncDecision(d({ status }), ON, TODAY), { send: "none", why: status });
    assert.deepEqual(syncDecision(d({ status, dispatchState: "sent" }), ON, TODAY), { send: "closed", reason: status });
  }
  assert.deepEqual(syncDecision(d({ status: "in_progress", dispatchState: "sent" }), ON, TODAY), { send: "open" });
  assert.deepEqual(syncDecision(d({ dispatchState: "closed" }), ON, TODAY), { send: "open" }, "closed then reopened goes again");
  assert.deepEqual(syncDecision(d({ status: "cancelled", dispatchState: "closed" }), ON, TODAY), { send: "none", why: "cancelled" });
});

/* ---------- what comes back ---------- */

test("people from the app: stored as names, shown read only, amber when nobody", () => {
  assert.equal(namesValue(["Jake", " Sam ", "Lee, Jr", 7, ""]), "Jake, Sam, Lee Jr");
  assert.equal(namesValue([]), "");
  assert.deepEqual(appPeopleLabel({ dispatchState: "sent", dispatchPeople: "Jake, Sam" }), { text: "In the app: Jake, Sam", needs: false });
  assert.deepEqual(appPeopleLabel({ dispatchState: "sent", dispatchPeople: "" }), { text: "Needs people in the app", needs: true });
  assert.equal(appPeopleLabel({ dispatchState: "sent", dispatchPeople: null }), null, "not heard back yet");
  assert.equal(appPeopleLabel({ dispatchState: "closed", dispatchPeople: "Jake" }), null);
  assert.equal(appPeopleLabel({ dispatchState: "sent", dispatchPeople: "", status: "completed" }), null);
});

/* ---------- the server side, with a stand-in database ---------- */

type Raw = { sql: string; values: unknown[] };
/** Records which tables are touched and every plain-SQL write. Any table it does not know about throws. */
function standInDb(opts: { settings?: Record<string, unknown>; visits?: Record<string, unknown>[]; failVisits?: boolean }) {
  const settings = { "dispatch.tasks": "on", "module.jobs": "crm", ...opts.settings };
  const visits = opts.visits ?? [];
  const touched = new Set<string>();
  const raw: Raw[] = [];
  const pick = (args: { where?: { id?: { in?: string[] } } }) => visits.filter((v) => !args?.where?.id?.in || args.where.id.in.includes(v.id as string));
  const tables: Record<string, unknown> = {
    crmSetting: { findUnique: async ({ where }: { where: { key: string } }) => (where.key in settings ? { key: where.key, value: settings[where.key as keyof typeof settings] } : null), upsert: async () => ({}) },
    crmVisit: {
      findMany: async (args: { where?: { id?: { in?: string[] } } }) => {
        if (opts.failVisits) throw new Error("database is down");
        return pick(args);
      },
    },
    $executeRaw: async (strings: TemplateStringsArray, ...values: unknown[]) => {
      raw.push({ sql: strings.join("?"), values });
      return 1;
    },
  };
  const db = new Proxy(tables, {
    get(t, k: string) {
      touched.add(k);
      if (k in t) return t[k];
      if (k === "then") return undefined;
      throw new Error(`unexpected use of ${k}`);
    },
  }) as unknown as PrismaClient;
  return { db, touched, raw };
}

const row = (over: Record<string, unknown> = {}) => ({ ...visit(), dispatchState: null, dispatchSentAt: null, dispatchTaskId: null, ...over });
const TASK = "0b9e7a10-1111-4222-8333-444455556666";

function bridge(reply: (body: { action: string; visits?: { visit_id: string; state: string; version: number }[]; visit_ids?: string[] }) => unknown) {
  const sent: { action: string; visits?: { visit_id: string; state: string; version: number; reason?: string; people?: unknown }[] }[] = [];
  const fetchImpl = async (_url: string, init?: RequestInit) => {
    const h = new Headers(init?.headers);
    const now = Number(h.get("x-pvs-ts"));
    if (!verifyBridgeSignature(CFG.secret, h.get("x-pvs-ts")!, String(init?.body), h.get("x-pvs-sig")!, now)) return new Response(JSON.stringify({ ok: false, error: "forbidden" }), { status: 403 });
    const body = JSON.parse(String(init?.body));
    sent.push(body);
    return new Response(JSON.stringify(reply(body)), { status: 200 });
  };
  return { fetchImpl, sent };
}

test("sync: an unassigned visit is sent with people [] and marked sent, without bumping its version", async () => {
  const s = standInDb({ visits: [row()] });
  const b = bridge((body) => ({ ok: true, results: body.visits!.map((v) => ({ visit_id: v.visit_id, result: "created", task_id: TASK })) }));
  const out = await syncVisitsToDispatch(s.db, ["visit_test_1"], { cfg: CFG, fetchImpl: b.fetchImpl, today: TODAY });
  assert.deepEqual(out, { sent: 1, closed: 0, failed: 0, skipped: 0 });
  assert.equal(b.sent[0].visits![0].state, "open");
  assert.deepEqual(b.sent[0].visits![0].people, []);
  assert.equal(s.raw.length, 1);
  assert.match(s.raw[0].sql, /UPDATE "CrmVisit" SET "dispatchState" = \?/);
  assert.ok(!/updatedAt/.test(s.raw[0].sql), "bookkeeping never bumps the version");
  assert.deepEqual(s.raw[0].values.slice(0, 3), ["sent", TASK, null]);
});

test("sync: Dispatch unreachable never throws; the problem is written on the visit", async () => {
  const s = standInDb({ visits: [row()] });
  const out = await syncVisitsToDispatch(s.db, ["visit_test_1"], { cfg: CFG, fetchImpl: async () => { throw new Error("offline"); }, today: TODAY });
  assert.equal(out.failed, 1);
  assert.equal(s.raw[0].values[0], "error");
  assert.match(String(s.raw[0].values[2]), /could not be reached/);
});

test("sync: a broken database never throws either", async () => {
  const s = standInDb({ visits: [row()], failVisits: true });
  const out = await syncVisitsToDispatch(s.db, ["visit_test_1"], { cfg: CFG, fetchImpl: async () => new Response("{}"), today: TODAY });
  assert.equal(out.failed, 1);
});

test("sync: off, unconfigured or not sent yet calls nobody", async () => {
  const b = bridge(() => ({ ok: true, results: [] }));
  await syncVisitsToDispatch(standInDb({ visits: [row()] }).db, ["visit_test_1"], { cfg: null, fetchImpl: b.fetchImpl, today: TODAY });
  await syncVisitsToDispatch(standInDb({ visits: [row()], settings: { "dispatch.tasks": "off" } }).db, ["visit_test_1"], { cfg: CFG, fetchImpl: b.fetchImpl, today: TODAY });
  await syncVisitsToDispatch(standInDb({ visits: [row()], settings: { "module.jobs": "jobber" } }).db, ["visit_test_1"], { cfg: CFG, fetchImpl: b.fetchImpl, today: TODAY });
  assert.equal(b.sent.length, 0);
});

test("sync: a visit cancelled here after it was sent is closed in Dispatch", async () => {
  const s = standInDb({ visits: [row({ status: "cancelled", dispatchState: "sent", dispatchTaskId: TASK })] });
  const b = bridge((body) => ({ ok: true, results: body.visits!.map((v) => ({ visit_id: v.visit_id, result: "closed", task_id: TASK })) }));
  const out = await syncVisitsToDispatch(s.db, ["visit_test_1"], { cfg: CFG, fetchImpl: b.fetchImpl, today: TODAY });
  assert.equal(out.closed, 1);
  assert.equal(b.sent[0].visits![0].state, "closed");
  assert.equal(b.sent[0].visits![0].reason, "cancelled");
  assert.equal(s.raw[0].values[0], "closed");
});

test("status: Dispatch done only records done-at and done-by; the visit, the outbox and the client are left alone", async () => {
  const s = standInDb({ visits: [{ id: "visit_test_1", status: "scheduled", dispatchDoneAt: null, dispatchPeople: null }] });
  const b = bridge(() => ({ ok: true, visits: [{ visit_id: "visit_test_1", task: "done", done_at: "2027-05-04T15:00:00Z", done_by: ["Jake", "Sam"], people: ["Jake", "Sam"] }] }));
  const out = await pullDispatchStatus(s.db, undefined, { cfg: CFG, fetchImpl: b.fetchImpl, today: TODAY });
  assert.equal(out.done, 1);
  // Only plain-SQL writes to the dispatch columns, and nothing else in the database was touched.
  assert.deepEqual([...s.touched].sort(), ["$executeRaw", "crmSetting", "crmVisit"]);
  for (const w of s.raw) {
    assert.match(w.sql, /^UPDATE "CrmVisit" SET "dispatch/);
    assert.ok(!/"status"|completed|Outbox/i.test(w.sql), w.sql);
  }
  const done = s.raw.find((w) => /dispatchDoneAt/.test(w.sql))!;
  assert.deepEqual(done.values.slice(0, 2), [new Date("2027-05-04T15:00:00Z"), "Jake, Sam"]);
});

test("status: the people the app gave each visit are stored, empty when nobody", async () => {
  const s = standInDb({ visits: [{ id: "a", status: "scheduled", dispatchDoneAt: null, dispatchPeople: null }, { id: "b", status: "scheduled", dispatchDoneAt: null, dispatchPeople: "Old Name" }, { id: "c", status: "scheduled", dispatchDoneAt: null, dispatchPeople: "Jake" }] });
  const b = bridge(() => ({ ok: true, visits: [
    { visit_id: "a", task: "open", done_at: null, done_by: [], people: ["Jake", "Sam"] },
    { visit_id: "b", task: "open", done_at: null, done_by: [], people: [] },
    { visit_id: "c", task: "started", done_at: null, done_by: [], people: ["Jake"] },
  ] }));
  await pullDispatchStatus(s.db, undefined, { cfg: CFG, fetchImpl: b.fetchImpl, today: TODAY });
  const people = s.raw.filter((w) => /dispatchPeople/.test(w.sql)).map((w) => w.values[0]);
  assert.deepEqual(people, ["Jake, Sam", ""], "c did not change, so it is not written");
});

test("status: a visit deleted here is closed in Dispatch as removed", async () => {
  const s = standInDb({ visits: [] });
  const b = bridge((body) => (body.action === "status" ? { ok: true, visits: [{ visit_id: "gone_visit", task: "open", done_at: null, done_by: [], people: [] }] } : { ok: true, results: [] }));
  const out = await pullDispatchStatus(s.db, undefined, { cfg: CFG, fetchImpl: b.fetchImpl, today: TODAY });
  assert.equal(out.removed, 1);
  const close = b.sent.find((x) => x.action === "upsert")!.visits![0];
  assert.equal(close.state, "closed");
  assert.equal(close.reason, "removed");
  assert.deepEqual(forbiddenKeys(b.sent), []);
});
