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
 *   - an incoming START, or staff recording a new "yes" with a note on how the
 *     client agreed, clears it;
 *   - linking a conversation, or adding the number to a client (new client,
 *     edit, import, extra phone), turns that client's texts off;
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

/** Every phone number on a client's file: the main one, extra numbers and their contacts' numbers. */
export async function clientPhones(db: Db, customerId: string): Promise<string[]> {
  const [c, methods] = await Promise.all([
    db.customer.findUnique({ where: { id: customerId }, select: { phone: true } }),
    db.crmContactMethod.findMany({ where: { customerId, kind: "phone" }, select: { normalized: true, value: true } }),
  ]);
  const out = new Set<string>();
  for (const raw of [c?.phone, ...methods.map((m) => m.normalized || m.value)]) {
    const k = optOutKey(raw);
    if (k) out.add(k);
  }
  return [...out];
}

/**
 * When any number on this client's file (or one of `extraPhones`, such as a
 * conversation being linked to them) replied STOP, the client is marked as
 * not to be texted. Returns true when it changed the client.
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

/** Staff recorded a new "yes" with a note on how the client agreed: their numbers are no longer opted out. */
export async function clearClientNumbers(db: Db, customerId: string, source: string, at: Date = new Date()): Promise<void> {
  const phones = await clientPhones(db, customerId);
  if (!phones.length) return;
  await db.crmSmsOptOut.updateMany({ where: { phone: { in: phones }, optedOut: true }, data: { optedOut: false, source: source.slice(0, 160), changedAt: at } });
}
