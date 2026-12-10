import { assigneeNames } from "./people-shared";

/**
 * Visits on the PVS Dispatch To-do list: the PURE parts (no database, no
 * network), so they can be tested on their own and shared by the screens.
 *
 * What goes to Dispatch is what a crew needs to do the work: the job number,
 * the service, where, when, who, the instructions, the access and pet notes
 * and the checklist. Never prices or any money, never the client's phone or
 * email, never the gate code, never the office note. Every text is passed
 * through `stripMoney`, and Dispatch refuses a whole call that carries a key
 * that even looks like money or contact details.
 */

export const DISPATCH_WINDOW_BEFORE = 1; // yesterday
export const DISPATCH_WINDOW_AFTER = 14; // owner default: two weeks ahead
export const MAX_UPSERT = 50;
export const MAX_STATUS_IDS = 200;
export const MAX_TASK_PEOPLE = 12;

/** Keys Dispatch refuses outright, anywhere in the body. Same rule on both sides. */
export const FORBIDDEN_KEY = /price|cents|total|tax|amount|invoice|phone|email/i;

/** The only keys a visit sent to Dispatch may carry. */
export const TASK_VISIT_KEYS = [
  "visit_id", "version", "state", "reason", "job_number", "title", "service", "note", "date",
  "window_start", "window_end", "duration_min", "address", "customer_name", "people", "crew_label",
] as const;

export type TaskState = "open" | "closed";
export type CloseReason = "cancelled" | "completed" | "skipped" | "unscheduled" | "out_of_range" | "not_sent" | "removed";

export type TaskVisit = {
  visit_id: string;
  version: number;
  state: TaskState;
  reason?: CloseReason;
  job_number: string;
  title: string;
  service: string;
  note: string;
  date: string;
  window_start: string | null;
  window_end: string | null;
  duration_min: number | null;
  address: string;
  customer_name: string;
  /** Always empty: people are given to the task in the Dispatch app's Schedule, never from here. */
  people: string[];
  crew_label: string | null;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isDispatchId = (v: unknown): v is string => typeof v === "string" && UUID.test(v);

/* ---------- money ---------- */

// The SAME rule Dispatch runs (src/lib/crmbridge.ts), checked against the shared test vector:
// "$55", "-$25", "$ 80", "CA$1,999.99/season", "US$ 50", "45$", "300 dollars", "12 CAD", and any stray "$".
const MONEY = /(?:-\s?)?(?:\b(?:CA|C|US|AU)\s?)?\$\s?\d[\d,]*(?:\.\d+)?(?:\s?\/\s?[a-z]+\b)?|\b\d[\d,]*(?:\.\d+)?\s?(?:\$(?!\s?\d)|dollars?\b|bucks\b|CAD\b|USD\b)(?:\s?\/\s?[a-z]+\b)?/gi;

/** Tidies each line after something was taken out of it. */
function tidy(s: string): string {
  const lines = s
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((l) => l.replace(/[ \t]{2,}/g, " ").replace(/\(\s*\)/g, "").replace(/ +([,.;:!?)])/g, "$1").replace(/[ \t]{2,}/g, " ").trim());
  return lines.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

/** Take every amount of money (and every stray $) out of a text. */
export function stripMoney(text: string | null | undefined): string {
  if (!text) return "";
  return tidy(text.replace(MONEY, " ").replace(/\$/g, " "));
}

const EMAIL = /[^\s@<>()]+@[^\s@<>()]+\.[a-z]{2,}/gi;
const PHONE = /(?:\+?1[\s.-]?)?\(?\b\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}\b(?:\s?(?:ext\.?|x)\s?\d{1,5})?/gi;
const CODE = /\b(gate|door|garage|lock\s?box|keypad|alarm|entry)\s*(?:code|combo|combination|pin|password)\b\s*(?:is\b|:|=|-|#)?\s*[A-Za-z0-9#*-]*/gi;

export const hasMoney = (text: string) => text.includes("$") || new RegExp(MONEY.source, "i").test(text);

/**
 * `stripMoney` until nothing is left. One pass is the exact shared rule; a
 * second is only ever needed when taking one amount out leaves another behind
 * ("5 $5 dollars" becomes "5 dollars"). Each pass makes the text shorter, so
 * this ends; if it somehow did not, the text is dropped rather than sent.
 */
export function noMoney(text: string | null | undefined): string {
  let s = stripMoney(text);
  for (let i = 0; i < 8 && hasMoney(s); i++) s = stripMoney(s);
  return hasMoney(s) ? "" : s;
}

/** Free text as it may reach a task: no money, no email address, no phone number, no gate or door code. Same rule as Dispatch. */
export function scrubText(text: string | null | undefined): string {
  if (!text) return "";
  return noMoney(text.replace(EMAIL, " ").replace(PHONE, " ").replace(CODE, (_m, what: string) => `${what} code: ask the office`));
}

/** Every key, at any depth, that Dispatch would refuse. Paths like `visits[0].unit_price`. */
export function forbiddenKeys(value: unknown, path = ""): string[] {
  const out: string[] = [];
  if (Array.isArray(value)) value.forEach((v, i) => out.push(...forbiddenKeys(v, `${path}[${i}]`)));
  else if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value)) {
      const p = path ? `${path}.${k}` : k;
      if (FORBIDDEN_KEY.test(k)) out.push(p);
      out.push(...forbiddenKeys(v, p));
    }
  }
  return out;
}

/** Every text value, at any depth, that still holds an amount of money. */
export function moneyInValues(value: unknown, path = ""): string[] {
  if (typeof value === "string") return hasMoney(value) ? [path] : [];
  if (Array.isArray(value)) return value.flatMap((v, i) => moneyInValues(v, `${path}[${i}]`));
  if (value && typeof value === "object") return Object.entries(value).flatMap(([k, v]) => moneyInValues(v, path ? `${path}.${k}` : k));
  return [];
}

/* ---------- building what is sent ---------- */

/** Only what this file reads. There is deliberately no gate code, office note, phone, email, price or total here. */
export type VisitForTask = {
  id: string;
  updatedAt: Date;
  /** People picked on the website (Crew Team). Never sent as people: only named in the note as a hint. */
  assignees?: unknown;
  status: string;
  date: string | null;
  windowStart: string | null;
  windowEnd: string | null;
  durationMin: number | null;
  title: string;
  instructions: string | null;
  checklist: unknown;
  job: { number: number };
  customer: { firstName: string; lastName: string | null; companyName: string | null; kind: string; updatedAt?: Date };
  property: { streetAddress: string; street2: string | null; city: string; accessNotes: string | null; petNotes: string | null; updatedAt?: Date } | null;
  lines: { name: string; description: string | null }[];
  crew: { name: string } | null;
};

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);
const clean = (s: string | null | undefined, n: number) => clip(scrubText(s), n);

function checklistLabels(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  return v.map((c) => (c && typeof c === "object" && typeof (c as { label?: unknown }).label === "string" ? (c as { label: string }).label : "")).filter(Boolean);
}

/**
 * The version Dispatch keeps: the latest change, in milliseconds, to the visit
 * or to the client or property it shows. Sending the same visit twice is a
 * no-op over there, an older copy never overwrites a newer one, and renaming a
 * client or fixing an address still reaches the task.
 */
export function taskVersion(v: Pick<VisitForTask, "updatedAt" | "customer" | "property">): number {
  return Math.max(...[v.updatedAt, v.customer.updatedAt, v.property?.updatedAt].filter((d): d is Date => d instanceof Date && !Number.isNaN(d.getTime())).map((d) => d.getTime()));
}

/** Each visit cut down to the keys Dispatch knows, in their order. Anything else on the object is dropped here. */
export function pickTaskKeys(t: TaskVisit | Record<string, unknown>): Record<string, unknown> {
  const o = t as Record<string, unknown>;
  return Object.fromEntries(TASK_VISIT_KEYS.filter((k) => Object.hasOwn(o, k)).map((k) => [k, o[k]]));
}

/**
 * The body of an upsert, and the last check before anything leaves: only the
 * known keys of each visit, then not one key that looks like money or contact
 * details and not one text holding an amount. Null when anything would; the
 * caller then sends nothing at all.
 */
export function upsertBody(visits: (TaskVisit | Record<string, unknown>)[]): { action: "upsert"; visits: Record<string, unknown>[] } | null {
  const body = { action: "upsert" as const, visits: visits.map(pickTaskKeys) };
  if (forbiddenKeys(body).length || moneyInValues(body).length) return null;
  return body;
}

/**
 * One visit as Dispatch receives it: day, time window, client name, job
 * title and service, address and the crew's note, and open or closed (with
 * why). Never a price, an amount, a line's money, a phone number or an email.
 */
export function visitToTaskPayload(v: VisitForTask, state: TaskState, reason?: CloseReason, today?: string): TaskVisit {
  const name = v.customer.kind === "commercial" && v.customer.companyName ? v.customer.companyName : `${v.customer.firstName} ${v.customer.lastName ?? ""}`.trim();
  const p = v.property;
  const service = v.lines.length
    ? v.lines.map((l) => [scrubText(l.name), scrubText(l.description)].filter(Boolean).join(": ")).filter(Boolean).join("; ")
    : scrubText(v.title);
  const labels = checklistLabels(v.checklist).map((l) => scrubText(l)).filter(Boolean);
  // People picked on the website (Crew Team) are a hint only: the app's Schedule is where people are put on the task.
  const picked = scrubText(assigneeNames(v.assignees));
  const note = [
    scrubText(v.instructions),
    p?.accessNotes ? `Access: ${scrubText(p.accessNotes)}` : "",
    p?.petNotes ? `Pets: ${scrubText(p.petNotes)}` : "",
    labels.length ? `Checklist: ${labels.join("; ")}` : "",
    picked ? `Office picked: ${picked}` : "",
  ].filter((s) => s && s.replace(/^(Access|Pets|Office picked): ?$/, "")).join("\n");
  const address = p ? [p.street2 ? `${p.street2}-${p.streetAddress}` : p.streetAddress, p.city].filter(Boolean).join(", ") : "";
  const out: TaskVisit = {
    visit_id: v.id,
    version: taskVersion(v),
    state,
    job_number: String(v.job.number),
    title: clean(v.title, 140) || `Job #${v.job.number}`,
    service: noMoney(clip(service, 600)),
    note: noMoney(clip(note, 1500)),
    date: v.date ?? today ?? "",
    window_start: v.windowStart || null,
    window_end: v.windowEnd || null,
    duration_min: v.durationMin && v.durationMin > 0 ? Math.min(v.durationMin, 24 * 60) : null,
    address: clip(scrubText(address), 200),
    customer_name: clean(name, 120),
    people: [],
    crew_label: v.crew ? clean(v.crew.name, 60) || null : null,
  };
  if (state === "closed" && reason) out.reason = reason;
  return out;
}

/** A close for a visit that no longer exists on the website: nothing about it is known except its id. */
export function removedTaskPayload(visitId: string, today: string, nowMs: number): TaskVisit {
  return {
    visit_id: visitId, version: nowMs, state: "closed", reason: "removed", job_number: "", title: "Removed", service: "", note: "",
    date: today, window_start: null, window_end: null, duration_min: null, address: "", customer_name: "", people: [], crew_label: null,
  };
}

/* ---------- when to send ---------- */

export type DispatchGate = {
  /** The bridge has its address and secret, and this is production. */
  configured: boolean;
  /** The owner switched "Send jobs to Dispatch" on. */
  switchOn: boolean;
  /** Jobs are run from the CRM (not Jobber). */
  jobsOnCrm: boolean;
};

export type DecisionInput = {
  status: string;
  date: string | null;
  dispatchState: string | null;
  dispatchSentAt: Date | null;
};

export type SyncDecision = { send: "open" } | { send: "closed"; reason: CloseReason } | { send: "none"; why: string };

const OPEN_STATUSES = ["scheduled", "on_my_way", "in_progress"];

function addDaysYmd(ymd: string, n: number): string {
  const d = new Date(`${ymd}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
export const dispatchWindow = (today: string) => ({ from: addDaysYmd(today, -DISPATCH_WINDOW_BEFORE), to: addDaysYmd(today, DISPATCH_WINDOW_AFTER) });

/**
 * What a visit should be in Dispatch right now. A close is only sent for a
 * visit that was sent before; a visit that never went stays off Dispatch.
 */
export function syncDecision(v: DecisionInput, gate: DispatchGate, today: string): SyncDecision {
  if (!gate.configured) return { send: "none", why: "not_configured" };
  if (!gate.switchOn) return { send: "none", why: "switched_off" };
  const wasSent = v.dispatchState === "sent" || v.dispatchState === "error";
  const close = (reason: CloseReason): SyncDecision => (wasSent ? { send: "closed", reason } : { send: "none", why: reason });

  if (!gate.jobsOnCrm && !v.dispatchSentAt) return close("not_sent");
  if (v.status === "cancelled") return close("cancelled");
  if (v.status === "completed") return close("completed");
  if (v.status === "skipped") return close("skipped");
  if (!OPEN_STATUSES.includes(v.status)) return close("cancelled");
  if (!v.date) return close("unscheduled");
  const w = dispatchWindow(today);
  if (v.date < w.from || v.date > w.to) return close("out_of_range");
  // No people needed: the task arrives unassigned and people are given to it in the app.
  return { send: "open" };
}

/* ---------- what Dispatch answers ---------- */

export type UpsertResult = { visit_id: string; result: "created" | "updated" | "unchanged" | "stale" | "closed" | "done_already" | "error"; task_id: string | null; error?: string };
export type StatusRow = { visit_id: string; task: "open" | "started" | "done" | "gone"; done_at: string | null; done_by: string[]; people?: string[] };

/** Names as stored on a visit: "Jake, Sam". Commas inside a name are dropped so the list splits back cleanly. */
export function namesValue(v: unknown): string {
  return (Array.isArray(v) ? v : []).filter((n): n is string => typeof n === "string").map((n) => n.replace(/,/g, " ").replace(/\s+/g, " ").trim().slice(0, 60)).filter(Boolean).slice(0, 12).join(", ");
}

/**
 * Who the Dispatch app gave a visit to, for the screens (read only). Null when
 * the visit is not on Dispatch or the app has not answered yet.
 */
export function appPeopleLabel(v: { dispatchState: string | null; dispatchPeople: string | null; status?: string }): { text: string; needs: boolean } | null {
  if (v.dispatchState !== "sent" || v.dispatchPeople === null) return null;
  if (v.status === "completed" || v.status === "cancelled") return null;
  return v.dispatchPeople.trim() ? { text: `In the app: ${v.dispatchPeople}`, needs: false } : { text: "Needs people in the app", needs: true };
}
export type DispatchPerson = { id: string; name: string; role: string | null; crew: string | null };

/** People as Dispatch lists them, read back safely. */
export function toDispatchPeople(v: unknown): DispatchPerson[] {
  if (!Array.isArray(v)) return [];
  const out: DispatchPerson[] = [];
  for (const r of v) {
    if (!r || typeof r !== "object") continue;
    const { id, name, role, crew } = r as Record<string, unknown>;
    if (!isDispatchId(id) || typeof name !== "string" || !name.trim() || out.some((p) => p.id === id.toLowerCase())) continue;
    out.push({ id: id.toLowerCase(), name: name.trim().slice(0, 80), role: typeof role === "string" ? role.slice(0, 30) : null, crew: typeof crew === "string" ? crew.slice(0, 60) : null });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

/** "Done in Dispatch by Sam and Alex" */
export function doneByLabel(names: string | null | undefined): string {
  const list = (names ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  if (!list.length) return "Done in Dispatch";
  return `Done in Dispatch by ${list.length === 1 ? list[0] : `${list.slice(0, -1).join(", ")} and ${list[list.length - 1]}`}`;
}
