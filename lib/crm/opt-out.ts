import type { PrismaClient } from "@prisma/client";
import { logCrm, SYSTEM_ACTOR, type Actor } from "./activity";
import { normalizePhone } from "./phone";

/**
 * STOP by phone number. Server-only (touches the database).
 *
 * A client's own text choice lives on the client (`smsConsent`). This keeps a
 * second record per NUMBER, so a STOP is never lost when it comes from a
 * number that is not on any client's file yet:
 *   - an incoming STOP marks the number opted out, matched to a client or not;
 *   - an incoming START, or STAFF recording a new "yes" with a note on how the
 *     client agreed (for the client's own numbers only), clears it;
 *   - linking a conversation, or adding the number to a client (new client,
 *     edit, import, extra phone), turns that client's texts off; a contact's
 *     number stays blocked on its own but does not turn the client off;
 *   - the outbox refuses to text an opted-out number, linked to a client or not.
 */

type Db = PrismaClient;

/** E.164 when the number can be read, else the trimmed input (so odd numbers still match themselves). */
export function optOutKey(raw: string | null | undefined): string | null {
  const t = (raw ?? "").trim();
  if (!t) return null;
  return normalizePhone(t) ?? t.slice(0, 32);
}

/** True when this number replied STOP and has not been cleared since. */
export async function numberOptedOut(db: Db, raw: string | null | undefined): Promise<boolean> {
  const phone = optOutKey(raw);
  if (!phone) return false;
  const row = await db.crmSmsOptOut.findUnique({ where: { phone }, select: { optedOut: true } });
  return !!row?.optedOut;
}

/** The numbers among these that are opted out. */
export async function optedOutNumbers(db: Db, raws: (string | null | undefined)[]): Promise<string[]> {
  const phones = [...new Set(raws.map(optOutKey).filter((p): p is string => !!p))];
  if (!phones.length) return [];
  const rows = await db.crmSmsOptOut.findMany({ where: { phone: { in: phones }, optedOut: true }, select: { phone: true } });
  return rows.map((r) => r.phone);
}

/** Record an incoming STOP (optedOut true) or START (false) for a number. */
export async function recordNumberChoice(db: Db, raw: string, optedOut: boolean, source: string, at: Date = new Date()): Promise<void> {
  const phone = optOutKey(raw);
  if (!phone) return;
  const data = { optedOut, source: source.slice(0, 160), changedAt: at };
  await db.crmSmsOptOut.upsert({ where: { phone }, create: { phone, ...data }, update: data });
}

/**
 * Phone numbers on a client's file. `own` (the default): the client's own
 * numbers, i.e. the main one and extra numbers on the client itself. `all`
 * adds the numbers of their contacts (spouse, tenant, property manager), who
 * are other people with their own STOP.
 */
export async function clientPhones(db: Db, customerId: string, which: "own" | "all" = "own"): Promise<string[]> {
  const [c, methods] = await Promise.all([
    db.customer.findUnique({ where: { id: customerId }, select: { phone: true } }),
    db.crmContactMethod.findMany({ where: { customerId, kind: "phone", ...(which === "own" ? { contactId: null } : {}) }, select: { normalized: true, value: true } }),
  ]);
  const out = new Set<string>();
  for (const raw of [c?.phone, ...methods.map((m) => m.normalized || m.value)]) {
    const k = optOutKey(raw);
    if (k) out.add(k);
  }
  return [...out];
}

/**
 * When any of the client's own numbers (or one of `extraPhones`, such as a
 * conversation being linked to them) replied STOP, the client is marked as
 * not to be texted. Returns true when it changed the client.
 *
 * A contact's number (a tenant, a spouse) is another person: their STOP stays
 * on their number, which the outbox never texts, but it does not turn off
 * texts to the client. That way a staff "yes" for the client (which clears
 * only the client's own numbers) is not undone by the next edit.
 */
export async function applyNumberOptOut(db: Db, customerId: string, extraPhones: (string | null | undefined)[] = [], actor: Actor = SYSTEM_ACTOR): Promise<boolean> {
  const stopped = await optedOutNumbers(db, [...(await clientPhones(db, customerId)), ...extraPhones]);
  if (!stopped.length) return false;
  const c = await db.customer.findUnique({ where: { id: customerId }, select: { smsConsent: true } });
  if (!c || c.smsConsent === "revoked") return false;
  await db.customer.update({
    where: { id: customerId },
    data: { smsConsent: "revoked", smsConsentAt: new Date(), smsConsentSource: "This number replied STOP by text" },
  });
  await logCrm(db, actor, { entityType: "Customer", entityId: customerId }, "sms_opt_out", `Texts turned off: ${stopped.join(", ")} replied STOP by text`);
  return true;
}

/**
 * Staff recorded a new "yes" with a note on how the client agreed: the
 * client's OWN numbers (the main one and extra numbers on the client itself)
 * are no longer opted out. Returns the numbers cleared.
 *
 * A contact's number (spouse, tenant, property manager) is another person who
 * replied STOP for themselves, so it stays opted out until that number replies
 * START. The outbox keeps refusing it.
 *
 * Call this only for a "yes" recorded by staff, never from anything a member
 * of the public can submit (the website form, a client link) or an import.
 */
export async function clearClientNumbers(db: Db, customerId: string, source: string, at: Date = new Date()): Promise<string[]> {
  const stopped = await optedOutNumbers(db, await clientPhones(db, customerId, "own"));
  if (!stopped.length) return [];
  await db.crmSmsOptOut.updateMany({ where: { phone: { in: stopped }, optedOut: true }, data: { optedOut: false, source: source.slice(0, 160), changedAt: at } });
  return stopped;
}

export type OptOutSyncResult = {
  /** Numbers kept as opted out. */
  optedOutNumbers: number;
  /** Clients with one of those numbers among their own numbers. */
  clientsWithStop: number;
  /** Of those, already marked do-not-text. */
  alreadyOff: number;
  /** Of those, still able to get texts: marked do-not-text when `apply` is on. */
  toTurnOff: number;
  /** How many were actually changed (0 on a dry run). */
  changed: number;
};

export const OPT_OUT_SYNC_ACTOR: Actor = { name: "STOP sync", kind: "system" };

/**
 * One-off catch-up: every client with one of their own numbers in the STOP
 * list (for example a STOP carried over by the migration from a conversation
 * never linked to them) is marked do-not-text, exactly as applyNumberOptOut
 * does when the client is next edited. With `apply` false nothing is written.
 * Returns counts only, never numbers or names.
 */
export async function syncClientOptOuts(db: Db, opts: { apply: boolean; actor?: Actor }): Promise<OptOutSyncResult> {
  const out: OptOutSyncResult = { optedOutNumbers: 0, clientsWithStop: 0, alreadyOff: 0, toTurnOff: 0, changed: 0 };
  const stops = new Set((await db.crmSmsOptOut.findMany({ where: { optedOut: true }, select: { phone: true } })).map((r) => r.phone));
  out.optedOutNumbers = stops.size;
  if (!stops.size) return out;

  const ids = new Set<string>();
  const methods = await db.crmContactMethod.findMany({ where: { kind: "phone", contactId: null }, select: { customerId: true, normalized: true, value: true } });
  for (const m of methods) {
    const k = optOutKey(m.normalized || m.value);
    if (k && stops.has(k)) ids.add(m.customerId);
  }
  const withPhone = await db.customer.findMany({ where: { phone: { not: null } }, select: { id: true, phone: true } });
  for (const c of withPhone) {
    const k = optOutKey(c.phone);
    if (k && stops.has(k)) ids.add(c.id);
  }
  out.clientsWithStop = ids.size;
  if (!ids.size) return out;

  const clients = await db.customer.findMany({ where: { id: { in: [...ids] } }, select: { id: true, smsConsent: true } });
  for (const c of clients) {
    if (c.smsConsent === "revoked") {
      out.alreadyOff++;
      continue;
    }
    out.toTurnOff++;
    if (opts.apply && (await applyNumberOptOut(db, c.id, [], opts.actor ?? OPT_OUT_SYNC_ACTOR))) out.changed++;
  }
  return out;
}
