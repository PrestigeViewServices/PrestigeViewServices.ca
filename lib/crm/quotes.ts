import type { Prisma, PrismaClient } from "@prisma/client";
import { siteConfig } from "@/lib/site";
import { logCrm, type Actor } from "./activity";
import { clientName } from "./client-shared";
import { day, money } from "./format";
import { linksConfigured, quotePath, siteOrigin } from "./links";
import { fillTemplate, queueMessage } from "./messaging";
import { guessCategory } from "./catalog";
import { syncJobVisits } from "./jobs";
import { getSetting } from "./settings";
import { numberOptedOut } from "./opt-out";
import { canText } from "./text-consent";
import { isIncluded, packagesIn, quoteTotals, type MathLine, type PackageKey } from "./quote-math";
import {
  DEFAULT_FOLLOW_UPS,
  DEFAULT_QUOTE_TERMS,
  QUOTE_EDITABLE,
  QUOTE_OPEN,
  QUOTE_STATUS_LABEL,
  cleanFollowUps,
  followUpDue,
  isExpired,
  type FollowUpSettings,
  type QuoteInput,
  type QuoteStatus,
} from "./quote-shared";

/**
 * Quote writes: build, send, client approval, changes, convert to job, and
 * the automatic follow-ups. Every function logs who did what. Server-only.
 */

type Db = PrismaClient;
type Tx = Prisma.TransactionClient;
const nn = (v: string | null | undefined) => (v && v.trim() ? v.trim() : null);
const ref = (id: string) => ({ entityType: "CrmQuote", entityId: id });
export const CLIENT_ACTOR = (name: string): Actor => ({ name: name.slice(0, 80) || "Client", kind: "client" });

const label = (s: string) => QUOTE_STATUS_LABEL[s as QuoteStatus] ?? s;

async function recalc(db: Db | Tx, id: string) {
  const q = await db.crmQuote.findUniqueOrThrow({ where: { id }, include: { lines: true } });
  const t = quoteTotals(q.lines as MathLine[], q);
  await db.crmQuote.update({
    where: { id },
    data: { subtotalCents: t.subtotalCents, discountCents: t.discountCents, taxCents: t.taxCents, totalCents: t.totalCents, depositCents: t.depositCents },
  });
  return t;
}

export async function createQuote(
  db: Db,
  actor: Actor,
  from: { customerId: string; requestId?: string | null; propertyId?: string | null; title?: string | null }
): Promise<string> {
  const client = await db.customer.findUnique({ where: { id: from.customerId }, include: { properties: { where: { archivedAt: null }, select: { id: true }, take: 2 } } });
  if (!client) throw new Error("Client not found");
  const request = from.requestId ? await db.crmRequest.findFirst({ where: { id: from.requestId, customerId: client.id } }) : null;
  if (from.requestId && !request) throw new Error("That request does not belong to this client");
  let propertyId = from.propertyId || request?.propertyId || (client.properties.length === 1 ? client.properties[0].id : null);
  if (propertyId) {
    const own = await db.property.findFirst({ where: { id: propertyId, customerId: client.id }, select: { id: true } });
    propertyId = own?.id ?? null;
  }
  const row = await db.crmQuote.create({
    data: {
      customerId: client.id,
      requestId: request?.id ?? null,
      propertyId,
      title: nn(from.title) ?? request?.title ?? "Quote",
      terms: await getSetting<string>(db, "quotes.defaultTerms", DEFAULT_QUOTE_TERMS),
      createdByName: actor.name,
    },
  });
  await logCrm(db, actor, ref(row.id), "created", `Quote #${row.number} started for ${clientName(client)}`);
  return row.id;
}

export async function saveQuote(db: Db, actor: Actor, id: string, input: QuoteInput): Promise<void> {
  const before = await db.crmQuote.findUnique({ where: { id }, include: { lines: true } });
  if (!before) throw new Error("Quote not found");
  if (!QUOTE_EDITABLE.includes(before.status as QuoteStatus)) {
    throw new Error(`This quote is ${label(before.status).toLowerCase()}. Use "Revise" to change it.`);
  }
  let propertyId: string | null = null;
  if (input.propertyId) {
    const own = await db.property.findFirst({ where: { id: input.propertyId, customerId: before.customerId }, select: { id: true } });
    if (!own) throw new Error("That property does not belong to this client");
    propertyId = own.id;
  }
  const catalogIds = [...new Set(input.lines.map((l) => l.catalogItemId).filter((v): v is string => !!v))];
  const known = new Set((await db.crmCatalogItem.findMany({ where: { id: { in: catalogIds } }, select: { id: true } })).map((r) => r.id));
  const packages = packagesIn(input.lines as MathLine[]);
  const selectedPackage = input.selectedPackage && packages.includes(input.selectedPackage) ? input.selectedPackage : null;

  const after = await db.$transaction(async (tx) => {
    await tx.crmQuoteLine.deleteMany({ where: { quoteId: id } });
    if (input.lines.length) {
      await tx.crmQuoteLine.createMany({
        data: input.lines.map((l, i) => ({
          quoteId: id,
          sort: i,
          catalogItemId: l.catalogItemId && known.has(l.catalogItemId) ? l.catalogItemId : null,
          name: l.name,
          description: nn(l.description),
          qtyHundredths: l.qtyHundredths,
          unitPriceCents: l.unitPriceCents,
          unitCostCents: l.unitCostCents,
          taxable: l.taxable,
          kind: l.kind,
          packageKey: l.kind === "package" ? l.packageKey : null,
          selected: l.kind === "optional" ? l.selected : false,
        })),
      });
    }
    await tx.crmQuote.update({
      where: { id },
      data: {
        title: input.title,
        propertyId,
        message: nn(input.message),
        internalNotes: nn(input.internalNotes),
        terms: nn(input.terms),
        discountKind: input.discountKind,
        discountValue: input.discountKind === "none" ? 0 : input.discountValue,
        depositKind: input.depositKind,
        depositValue: input.depositKind === "none" ? 0 : input.depositValue,
        selectedPackage,
        validUntil: nn(input.validUntil),
        followUpsOn: input.followUpsOn,
      },
    });
    return recalc(tx, id);
  });

  const notes: string[] = [];
  if (before.title !== input.title) notes.push(`title is now "${input.title}"`);
  if (before.lines.length !== input.lines.length) notes.push(`${input.lines.length} line${input.lines.length === 1 ? "" : "s"} (was ${before.lines.length})`);
  if (before.totalCents !== after.totalCents) notes.push(`total ${money(before.totalCents)} to ${money(after.totalCents)}`);
  if ((before.validUntil ?? "") !== (input.validUntil ?? "")) notes.push(input.validUntil ? `valid until ${input.validUntil}` : "no expiry");
  await logCrm(db, actor, ref(id), "updated", `Quote #${before.number} saved${notes.length ? `: ${notes.join(", ")}` : ""}`);
}

/* ---------- sending ---------- */

export const QUOTE_TEMPLATES = {
  sentSubject: "Your quote from Prestige View Services (#{{number}})",
  sentEmail:
    "Hi {{first_name}},\n\nThanks for the chance to quote: {{title}}.\n\nYou can see the full quote, pick any options and approve it online here:\n\n{{link}}\n\nTotal: {{total}} including HST.{{valid_line}}\n\nQuestions? Reply to this email or call {{phone}}.\n\nPrestige View Services",
  sentSms: "Hi {{first_name}}, your quote for {{title}} is ready: {{link}}",
  followSubject: "Following up on your quote (#{{number}})",
  followEmail:
    "Hi {{first_name}},\n\nJust checking in on the quote we sent for {{title}}. It is still here whenever you are ready:\n\n{{link}}\n\nIf anything needs changing, use the \"Request changes\" button on that page or reply to this email.\n\nPrestige View Services",
  followSms: "Hi {{first_name}}, just checking in on your quote for {{title}}: {{link}}",
};

type QuoteForMessage = { id: string; number: number; title: string; totalCents: number; validUntil: string | null; linkVersion: number; customer: { firstName: string; companyName: string | null } };

function messageFields(q: QuoteForMessage): Record<string, string> | null {
  const path = quotePath(q.id, q.linkVersion);
  if (!path) return null;
  return {
    first_name: q.customer.firstName || q.customer.companyName || "there",
    title: q.title,
    number: String(q.number),
    total: money(q.totalCents),
    link: `${siteOrigin()}${path}`,
    valid_line: q.validUntil ? ` This quote is good until ${day(`${q.validUntil}T12:00:00Z`)}.` : "",
    phone: siteConfig.phone,
  };
}

/** The client link for a quote, or null when no link secret is set. */
export function quoteLink(q: { id: string; linkVersion: number }): string | null {
  const path = quotePath(q.id, q.linkVersion);
  return path ? `${siteOrigin()}${path}` : null;
}

export type SendOutcome = { queuedIds: string[]; notes: string[]; link: string };

/**
 * Mark a quote as sent and queue the email and/or text. The messages go
 * through the outbox, so in test mode the client receives nothing.
 */
export async function sendQuote(db: Db, actor: Actor, id: string, via: { email: boolean; sms: boolean }, now: Date = new Date()): Promise<SendOutcome> {
  const q = await db.crmQuote.findUnique({ where: { id }, include: { customer: true, lines: true } });
  if (!q) throw new Error("Quote not found");
  if (!QUOTE_EDITABLE.includes(q.status as QuoteStatus)) throw new Error(`This quote is ${label(q.status).toLowerCase()} and cannot be sent again.`);
  if (!q.lines.length) throw new Error("Add at least one line before sending");
  if (isExpired(q.validUntil, now)) throw new Error("The valid-until date has passed. Move it forward first.");
  if (!linksConfigured()) throw new Error("Client links are not set up yet. Add CRM_LINK_SECRET in Vercel (CRM Settings explains how).");
  const fields = messageFields(q)!;
  const notes: string[] = [];
  const queuedIds: string[] = [];
  // 30-second window: a double tap on Send cannot queue the same message twice.
  const stamp = Math.floor(now.getTime() / 30_000);

  if (via.email) {
    if (!q.customer.email) notes.push("No email on file, so no email was queued.");
    else {
      const r = await queueMessage(db, {
        channel: "email", to: q.customer.email, kind: "quote_sent", entityType: "CrmQuote", entityId: q.id, customerId: q.customerId, createdByName: actor.name,
        subject: fillTemplate(QUOTE_TEMPLATES.sentSubject, fields), body: fillTemplate(QUOTE_TEMPLATES.sentEmail, fields), dedupeKey: `quote:${q.id}:send:${stamp}:email`,
      });
      if (r.created) queuedIds.push(r.id);
    }
  }
  // Sending a quote the client asked for is a service text: no recorded opt-in needed, never after STOP.
  const smsCheck = canText({ ...q.customer, numberOptedOut: via.sms ? await numberOptedOut(db, q.customer.phone) : false }, "service");
  if (via.sms) {
    if (!smsCheck.ok) notes.push(smsCheck.reason === "no_number" ? "No phone on file, so no text was queued." : "This client replied STOP to texts, so no text was queued.");
    else if (!q.customer.phone) notes.push("No phone on file, so no text was queued.");
    else {
      const r = await queueMessage(db, {
        channel: "sms", to: q.customer.phone, kind: "quote_sent", entityType: "CrmQuote", entityId: q.id, customerId: q.customerId, createdByName: actor.name,
        body: fillTemplate(QUOTE_TEMPLATES.sentSms, fields), dedupeKey: `quote:${q.id}:send:${stamp}:sms`,
      });
      if (r.created) queuedIds.push(r.id);
    }
  }

  const first = !q.sentAt;
  await db.crmQuote.update({
    where: { id },
    data: {
      status: q.status === "viewed" ? "viewed" : "sent",
      sentAt: now,
      // Sending again restarts the follow-up clock.
      followUpCount: 0,
      lastFollowUpAt: null,
      changesRequestedAt: q.status === "changes_requested" ? null : q.changesRequestedAt,
    },
  });
  if (q.requestId) await db.crmRequest.updateMany({ where: { id: q.requestId, status: { in: ["new", "assessment_scheduled"] } }, data: { status: "quoted" } });
  const how = [via.email && q.customer.email ? "email" : null, via.sms && smsCheck.ok ? "text" : null].filter(Boolean).join(" and ");
  await logCrm(db, actor, ref(id), "sent", `Quote #${q.number} ${first ? "sent" : "sent again"}${how ? ` by ${how}` : " (link only, no message queued)"} for ${money(q.totalCents)}`);
  return { queuedIds, notes, link: fields.link };
}

/* ---------- the client's side ---------- */

/** First time the client opens the link. Returns true when this call was the first view. */
export async function markViewed(db: Db, id: string, now: Date = new Date()): Promise<boolean> {
  const done = await db.crmQuote.updateMany({ where: { id, status: "sent" }, data: { status: "viewed", viewedAt: now } });
  if (done.count !== 1) return false;
  const q = await db.crmQuote.findUnique({ where: { id }, select: { number: true } });
  await logCrm(db, CLIENT_ACTOR("Client"), ref(id), "viewed", `Quote #${q?.number} opened by the client`);
  return true;
}

export type Selections = { selectedPackage: PackageKey | null; optionalIds: string[] };

async function applySelections(tx: Db | Tx, id: string, sel: Selections) {
  const q = await tx.crmQuote.findUniqueOrThrow({ where: { id }, include: { lines: true } });
  const packages = packagesIn(q.lines as MathLine[]);
  const pick = sel.selectedPackage && packages.includes(sel.selectedPackage) ? sel.selectedPackage : null;
  const want = new Set(sel.optionalIds);
  for (const l of q.lines) {
    if (l.kind !== "optional") continue;
    const on = want.has(l.id);
    if (l.selected !== on) await tx.crmQuoteLine.update({ where: { id: l.id }, data: { selected: on } });
  }
  await tx.crmQuote.update({ where: { id }, data: { selectedPackage: pick } });
  return { totals: await recalc(tx, id), packages, pick };
}

export const MAX_SIGNATURE_CHARS = 200_000;

/** A signature must be a PNG data URL of sane size. Returns it, or throws a message the client can read. */
export function cleanSignature(raw: string | null | undefined): string {
  const s = (raw ?? "").trim();
  if (!s) throw new Error("Please sign in the box before approving");
  if (!/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(s)) throw new Error("The signature did not come through. Clear it and sign again.");
  if (s.length > MAX_SIGNATURE_CHARS) throw new Error("The signature is too large. Clear it and sign again.");
  if (s.length < 400) throw new Error("Please sign in the box before approving");
  return s;
}

/** Approval from the client link: their choices, their typed name and a drawn signature. */
export async function approveByClient(
  db: Db,
  id: string,
  input: { name: string; signature: string; ip?: string | null } & Selections,
  now: Date = new Date()
): Promise<{ number: number; totalCents: number; depositCents: number }> {
  const name = input.name.trim().replace(/\s+/g, " ").slice(0, 80);
  if (name.length < 2) throw new Error("Please type your full name");
  const signature = cleanSignature(input.signature);
  const q = await db.crmQuote.findUnique({ where: { id }, select: { status: true, validUntil: true, number: true } });
  if (!q) throw new Error("Quote not found");
  if (q.status === "approved" || q.status === "converted") throw new Error("This quote has already been approved. Thank you!");
  if (!QUOTE_OPEN.includes(q.status as QuoteStatus)) throw new Error("This quote is not open for approval right now. Please call us.");
  if (isExpired(q.validUntil, now)) throw new Error("This quote has expired. Please call us and we will refresh it.");

  const result = await db.$transaction(async (tx) => {
    const { totals, packages, pick } = await applySelections(tx, id, input);
    if (packages.length && !pick) throw new Error("Please choose a package first");
    // Only one approval can win, even if the button is tapped twice.
    const won = await tx.crmQuote.updateMany({
      where: { id, status: { in: QUOTE_OPEN } },
      data: { status: "approved", approvedAt: now, approvedName: name, approvedVia: "client link", approvedIp: input.ip?.slice(0, 60) ?? null, signatureData: signature },
    });
    if (won.count !== 1) throw new Error("This quote has already been approved. Thank you!");
    return totals;
  });
  await logCrm(db, CLIENT_ACTOR(name), ref(id), "approved", `Quote #${q.number} approved and signed by ${name} for ${money(result.totalCents)}`);
  return { number: q.number, totalCents: result.totalCents, depositCents: result.depositCents };
}

/** Approval recorded by staff when the client said yes by phone or in person. No signature. */
export async function approveByStaff(db: Db, actor: Actor, id: string, clientSaid: string, now: Date = new Date()): Promise<void> {
  const q = await db.crmQuote.findUnique({ where: { id }, include: { lines: true } });
  if (!q) throw new Error("Quote not found");
  if (!QUOTE_EDITABLE.includes(q.status as QuoteStatus)) throw new Error(`This quote is already ${label(q.status).toLowerCase()}.`);
  if (!q.lines.length) throw new Error("Add at least one line first");
  if (packagesIn(q.lines as MathLine[]).length && !q.selectedPackage) throw new Error("Pick which package the client chose, save, then approve");
  const who = clientSaid.trim().slice(0, 80) || "the client";
  await recalc(db, id);
  await db.crmQuote.update({ where: { id }, data: { status: "approved", approvedAt: now, approvedName: who, approvedVia: `staff (${actor.name}), on the client's word` } });
  if (q.requestId) await db.crmRequest.updateMany({ where: { id: q.requestId, status: { in: ["new", "assessment_scheduled"] } }, data: { status: "quoted" } });
  await logCrm(db, actor, ref(id), "approved", `Quote #${q.number} marked approved by ${actor.name} on the word of ${who}. No signature on file.`);
}

export async function requestChangesByClient(db: Db, id: string, text: string, now: Date = new Date()): Promise<{ number: number }> {
  const body = text.trim().slice(0, 2000);
  if (body.length < 3) throw new Error("Please tell us what you would like changed");
  const q = await db.crmQuote.findUnique({ where: { id }, select: { status: true, number: true } });
  if (!q) throw new Error("Quote not found");
  if (!QUOTE_OPEN.includes(q.status as QuoteStatus)) throw new Error("This quote is not open for changes right now. Please call us.");
  await db.crmQuote.update({ where: { id }, data: { status: "changes_requested", changeRequest: body, changesRequestedAt: now } });
  await logCrm(db, CLIENT_ACTOR("Client"), ref(id), "changes_requested", `Quote #${q.number}: the client asked for changes: ${body.slice(0, 300)}`);
  return { number: q.number };
}

/* ---------- staff: revise, archive, cancel links, convert ---------- */

/** Reopen an approved quote for editing. The approval and signature are cleared and old links stop working. */
export async function reviseQuote(db: Db, actor: Actor, id: string): Promise<void> {
  const q = await db.crmQuote.findUnique({ where: { id } });
  if (!q) throw new Error("Quote not found");
  if (q.status === "converted") throw new Error("This quote is already a job. Change the job instead.");
  if (q.status === "draft") return;
  await db.crmQuote.update({
    where: { id },
    data: { status: "draft", approvedAt: null, approvedName: null, approvedVia: null, approvedIp: null, signatureData: null, archivedAt: null, linkVersion: { increment: 1 } },
  });
  await logCrm(db, actor, ref(id), "revised", `Quote #${q.number} reopened as a draft (was ${label(q.status).toLowerCase()}). Links sent before now no longer work.`);
}

export async function setQuoteArchived(db: Db, actor: Actor, id: string, archived: boolean): Promise<void> {
  const q = await db.crmQuote.findUnique({ where: { id } });
  if (!q) throw new Error("Quote not found");
  if (q.status === "converted") throw new Error("A quote that became a job cannot be archived.");
  if (archived === (q.status === "archived")) return;
  await db.crmQuote.update({ where: { id }, data: archived ? { status: "archived", archivedAt: new Date() } : { status: "draft", archivedAt: null } });
  await logCrm(db, actor, ref(id), archived ? "archived" : "restored", `Quote #${q.number} ${archived ? "archived" : "restored as a draft"}`);
}

export async function cancelQuoteLinks(db: Db, actor: Actor, id: string): Promise<void> {
  const q = await db.crmQuote.update({ where: { id }, data: { linkVersion: { increment: 1 } }, select: { number: true } });
  await logCrm(db, actor, ref(id), "links_cancelled", `Quote #${q.number}: every link sent so far was cancelled`);
}

/** One click: an approved quote becomes a job with the lines the client chose. Safe to press twice. */
export async function convertQuote(db: Db, actor: Actor, id: string, now: Date = new Date()): Promise<string> {
  const q = await db.crmQuote.findUnique({ where: { id }, include: { lines: { orderBy: { sort: "asc" } }, job: true, customer: true } });
  if (!q) throw new Error("Quote not found");
  if (q.job) return q.job.id;
  if (q.status !== "approved") throw new Error("Only an approved quote can become a job");
  const lines = q.lines.filter((l) => isIncluded(l as MathLine, q.selectedPackage));
  if (!lines.length) throw new Error("This quote has no included lines");
  const totals = quoteTotals(q.lines as MathLine[], q);
  // The job is priced from its own lines from here on, so a quote discount comes across as negative
  // lines, split the way HST was worked out: the taxable share lowers the tax, the rest does not.
  const taxableBefore = lines.filter((l) => l.taxable).reduce((a, l) => a + Math.round((l.qtyHundredths * l.unitPriceCents) / 100), 0);
  const taxableOff = totals.subtotalCents > 0 ? Math.round((totals.discountCents * taxableBefore) / totals.subtotalCents) : 0;
  const discountLines = [
    { name: "Discount", cents: taxableOff, taxable: true },
    { name: taxableOff ? "Discount (non-taxable items)" : "Discount", cents: totals.discountCents - taxableOff, taxable: false },
  ].filter((d) => d.cents > 0);
  // The schedule is coloured by division: take it from the price list items on the quote.
  const itemIds = lines.map((l) => l.catalogItemId).filter((x): x is string => !!x);
  const cats = itemIds.length ? await db.crmCatalogItem.findMany({ where: { id: { in: itemIds } }, select: { category: true } }) : [];
  const tally = new Map<string, number>();
  for (const c of cats) tally.set(c.category, (tally.get(c.category) ?? 0) + 1);
  const division = [...tally.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? guessCategory(`${q.title} ${lines.map((l) => l.name).join(" ")}`);
  const jobId = await db.$transaction(async (tx) => {
    const job = await tx.crmJob.create({
      data: {
        customerId: q.customerId,
        propertyId: q.propertyId,
        quoteId: q.id,
        title: q.title,
        division,
        notes: q.internalNotes,
        subtotalCents: totals.subtotalCents - totals.discountCents,
        taxCents: totals.taxCents,
        totalCents: totals.totalCents,
        createdByName: actor.name,
        lines: {
          create: [
            ...lines.map((l, i) => ({ sort: i, name: l.name, description: l.description, qtyHundredths: l.qtyHundredths, unitPriceCents: l.unitPriceCents, unitCostCents: l.unitCostCents, taxable: l.taxable })),
            ...discountLines.map((d, i) => ({ sort: lines.length + i, name: d.name, qtyHundredths: 100, unitPriceCents: -d.cents, unitCostCents: 0, taxable: d.taxable })),
          ],
        },
      },
    });
    await tx.crmQuote.update({ where: { id }, data: { status: "converted", convertedAt: now } });
    if (q.requestId) await tx.crmRequest.updateMany({ where: { id: q.requestId, status: { not: "archived" } }, data: { status: "converted" } });
    if (q.customer.status === "lead") await tx.customer.update({ where: { id: q.customerId }, data: { status: "active" } });
    return job.id;
  });
  const job = await db.crmJob.findUniqueOrThrow({ where: { id: jobId }, select: { number: true } });
  await logCrm(db, actor, ref(id), "converted", `Quote #${q.number} converted to job #${job.number}`);
  await logCrm(db, actor, { entityType: "CrmJob", entityId: jobId }, "created", `Job #${job.number} created from quote #${q.number} for ${clientName(q.customer)} (${money(totals.totalCents)})`);
  if (q.customer.status === "lead") await logCrm(db, actor, { entityType: "Customer", entityId: q.customerId }, "updated", "Status: lead to active (first job created)");
  // Its first visit, not scheduled yet, so the work shows up in the schedule's Unscheduled panel.
  await syncJobVisits(db, actor, jobId);
  return jobId;
}

/* ---------- automatic follow-ups ---------- */

export async function followUpSettings(db: Db): Promise<FollowUpSettings> {
  return cleanFollowUps(await getSetting<unknown>(db, "auto.quoteFollowUps", DEFAULT_FOLLOW_UPS));
}

/**
 * Queue the follow-up that is due for every quote still waiting on a client.
 * Idempotent: the outbox key is the quote, its link version and the follow-up
 * number, so running this twice (or twice at once) queues nothing extra.
 */
export async function runQuoteFollowUps(db: Db, now: Date = new Date()): Promise<{ checked: number; queued: number }> {
  const settings = await followUpSettings(db);
  const out = { checked: 0, queued: 0 };
  if (!settings.on || !linksConfigured()) return out;
  const waiting = await db.crmQuote.findMany({
    where: { status: { in: ["sent", "viewed"] }, followUpsOn: true, sentAt: { not: null }, followUpCount: { lt: settings.days.length } },
    include: { customer: true },
    take: 200,
    orderBy: { sentAt: "asc" },
  });
  for (const q of waiting) {
    out.checked++;
    const n = followUpDue(q, settings, now);
    if (n === null) continue;
    const fields = messageFields(q);
    if (!fields) continue;
    const key = `quote:${q.id}:v${q.linkVersion}:followup:${n}`;
    let queued = 0;
    if (settings.email && q.customer.email) {
      const r = await queueMessage(db, {
        channel: "email", to: q.customer.email, kind: "quote_followup", entityType: "CrmQuote", entityId: q.id, customerId: q.customerId, createdByName: "Automatic follow-up",
        subject: fillTemplate(QUOTE_TEMPLATES.followSubject, fields), body: fillTemplate(QUOTE_TEMPLATES.followEmail, fields), dedupeKey: `${key}:email`,
      });
      if (r.created) queued++;
    }
    // A follow-up nudges the client to buy, so it is treated as promotional: it needs their recorded yes to texts.
    if (settings.sms && q.customer.phone && canText(q.customer, "marketing").ok) {
      const r = await queueMessage(db, {
        channel: "sms", to: q.customer.phone, kind: "quote_followup", entityType: "CrmQuote", entityId: q.id, customerId: q.customerId, createdByName: "Automatic follow-up",
        body: fillTemplate(QUOTE_TEMPLATES.followSms, fields), dedupeKey: `${key}:sms`,
      });
      if (r.created) queued++;
    }
    // Count it only if this run is the one that moved the counter, so two runs at once cannot skip a step.
    const moved = await db.crmQuote.updateMany({ where: { id: q.id, followUpCount: n }, data: { followUpCount: n + 1, lastFollowUpAt: now } });
    if (moved.count === 1) {
      out.queued += queued;
      await logCrm(db, { name: "Automatic follow-up", kind: "system" }, ref(q.id), "followup", `Quote #${q.number}: follow-up ${n + 1} of ${settings.days.length} ${queued ? "queued" : "skipped (no email, and no text consent)"}`);
    }
  }
  return out;
}
