"use server";

import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { requireRole } from "@/lib/auth";
import { RANKS, toCheckItems, type CrewRank, awardAuto, setCrewSetting } from "@/lib/crew-app";
import { mirrorStop } from "@/lib/crm/crew-sync";
import { logCrm, type Actor } from "@/lib/crm/activity";
import { createEnrollment, SETTING_REQUIRE_LINK } from "@/lib/gameplan/crew-auth";
import * as members from "@/lib/gameplan/members";
import * as plans from "@/lib/gameplan/plans";
import { awardManual, voidPointEntry } from "@/lib/gameplan/points";
import { SETTING_PRIVATE_PHOTOS, testPrivateStorage, type PhotoSelfTest } from "@/lib/gameplan/photos";
import { reopenStop } from "@/lib/gameplan/stops";

/**
 * Everything the office can change in Game Plan.
 *
 * Every action here does three things, in this order: checks who is signed
 * in, checks the input, then does the work and writes one line to the
 * activity log. tests/gameplan-guards.test.ts fails the build if an action
 * is added without the sign-in check.
 */

const ROLES = ["ultimate_admin", "admin", "manager"] as const;

export type ActionResult = { ok: true } | { ok: false; error: string };
const fail = (error: string): { ok: false; error: string } => ({ ok: false, error });

function db() {
  const d = getDb();
  if (!d) throw new Error("DB not configured");
  return d;
}

/** The signed-in staff member, as the name and level the activity log records. */
async function staff(level: "office" | "owner" = "office"): Promise<Actor> {
  const s = await requireRole([...ROLES]);
  if (level === "owner" && s.staffRole !== "owner") throw new Error("Only an owner sign-in can do this");
  return { name: s.name, kind: s.staffRole };
}

function revalidateAll() {
  for (const p of ["", "/live", "/points", "/photos", "/leads", "/issues", "/team", "/week", "/activity"]) {
    revalidatePath(`/admin/game-plan${p}`);
  }
}

const id = z.string().trim().min(1).max(40);
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

// ---- Plans -------------------------------------------------------------------

const stopSchema = z.object({
  id: z.string().max(40).optional(),
  time: z.string().trim().max(20).optional().default(""),
  upsell: z.string().trim().max(200).optional().default(""),
  address: z.string().trim().min(1).max(200),
  service: z.string().trim().max(120).optional().default(""),
  note: z.string().trim().max(300).optional().default(""),
  customerName: z.string().trim().max(80).optional().default(""),
  customerPhone: z.string().trim().max(30).optional().default(""),
  phoneVisibility: z.enum(["ALL", "LEADS", "NONE"]).optional().default("LEADS"),
});

const planSchema = z.object({
  crewId: id,
  date: day,
  headline: z.string().trim().max(80).optional().default(""),
  truck: z.string().trim().max(40).optional().default(""),
  trailer: z.boolean().optional().default(false),
  startTime: z.string().trim().max(20).optional().default(""),
  weather: z.string().trim().max(120).optional().default(""),
  mission: z.string().trim().max(300).optional().default(""),
  brief: z.string().trim().max(1500).optional().default(""),
  headsUp: z.string().trim().max(1500).optional().default(""),
  contact: z.string().trim().max(160).optional().default(""),
  tomorrowDrop: z.string().trim().max(20).optional().default(""),
  leadId: z.string().max(40).optional().default(""),
  gear: z.array(z.string().trim().max(80)).max(30).optional().default([]),
  endOfDay: z.array(z.string().trim().max(80)).max(30).optional().default([]),
  published: z.boolean().default(true),
  stops: z.array(stopSchema).max(60),
});

export type PlanInput = z.input<typeof planSchema>;
export type SavePlanResult = plans.SavePlanResult;

/**
 * Create or update the plan for one crew on one day. Stops that keep their
 * id keep their status and photos; new stops start PENDING. A stop left off
 * the list is removed only if nothing has happened on it: a stop that was
 * done, skipped, photographed or paid points is kept, and the answer says so.
 */
export async function savePlan(input: PlanInput): Promise<SavePlanResult> {
  const by = await staff();
  const parsed = planSchema.safeParse(input);
  if (!parsed.success) return fail("Check the plan: every stop needs an address, and a field is too long.");
  const out = await plans.savePlan(db(), by, parsed.data);
  revalidateAll();
  return out;
}

/** Deletes a plan nobody has worked. A plan with finished work is refused; save it as a draft to hide it. */
export async function deletePlan(planId: string): Promise<ActionResult> {
  const by = await staff();
  const p = id.safeParse(planId);
  if (!p.success) return fail("Bad request.");
  const out = await plans.deletePlan(db(), by, p.data);
  revalidateAll();
  return out;
}

/** Copies a crew's most recent plan before `date` onto `date` as a draft. */
export async function copyPreviousPlan(crewId: string, date: string): Promise<SavePlanResult> {
  await staff();
  const p = z.object({ crewId: id, date: day }).safeParse({ crewId, date });
  if (!p.success) return fail("Bad request.");
  const prev = await db().gamePlan.findFirst({
    where: { crewId: p.data.crewId, date: { lt: p.data.date } },
    orderBy: { date: "desc" },
    include: { stops: { orderBy: { sortOrder: "asc" } } },
  });
  if (!prev) return fail("No earlier plan for this crew.");
  return savePlan({
    crewId: p.data.crewId,
    date: p.data.date,
    headline: prev.headline ?? "",
    truck: prev.truck ?? "",
    trailer: prev.trailer,
    startTime: prev.startTime ?? "",
    weather: "",
    mission: prev.mission ?? "",
    brief: "",
    headsUp: "",
    contact: prev.contact ?? "",
    tomorrowDrop: prev.tomorrowDrop ?? "",
    leadId: prev.leadId ?? "",
    gear: toCheckItems(prev.gear).map((g) => g.label),
    endOfDay: toCheckItems(prev.endOfDay).map((g) => g.label),
    published: false,
    stops: prev.stops.map((s) => ({ time: s.time ?? "", upsell: s.upsell ?? "", address: s.address, service: s.service ?? "", note: s.note ?? "", customerName: s.customerName ?? "", customerPhone: s.customerPhone ?? "", phoneVisibility: s.phoneVisibility })),
  });
}

const weekSchema = z.object({
  crewId: id,
  days: z.array(z.object({
    date: day,
    headline: z.string().trim().max(80),
    startTime: z.string().trim().max(20).optional().default(""),
    truck: z.string().trim().max(40).optional().default(""),
  })).max(14),
});
export type WeekInput = z.input<typeof weekSchema>;

/**
 * Save the week grid for one crew. Each day becomes (or updates) a
 * published GamePlan with a headline; stops and briefs already on that
 * day are left alone. A day cleared to blank with no stops is deleted so
 * the crew sees "not planned yet" rather than an empty plan.
 */
export async function saveWeek(input: WeekInput): Promise<ActionResult> {
  const by = await staff();
  const parsed = weekSchema.safeParse(input);
  if (!parsed.success) return fail("Check the week: a field is too long.");
  const d = parsed.data;
  const prisma = db();
  for (const one of d.days) {
    const existing = await prisma.gamePlan.findUnique({
      where: { crewId_date: { crewId: d.crewId, date: one.date } },
      include: { _count: { select: { stops: true } } },
    });
    const blank = !one.headline && !one.startTime && !one.truck;
    if (!existing) {
      if (blank) continue;
      await prisma.gamePlan.create({
        data: { crewId: d.crewId, date: one.date, headline: one.headline || null, startTime: one.startTime || null, truck: one.truck || null, published: true },
      });
    } else if (blank && existing._count.stops === 0 && !existing.brief) {
      await prisma.gamePlan.delete({ where: { id: existing.id } });
    } else {
      await prisma.gamePlan.update({
        where: { id: existing.id },
        data: { headline: one.headline || null, startTime: one.startTime || null, truck: one.truck || null, published: existing.published || !!one.headline },
      });
    }
  }
  await logCrm(prisma, by, { entityType: "Crew", entityId: d.crewId }, "week_saved", `Saved the week grid (${d.days.length} days from ${d.days[0]?.date ?? "?"})`);
  revalidateAll();
  return { ok: true };
}

/**
 * Office override: mark a stop pending, done or skipped without photos.
 * Reopening takes back the photo points the stop earned, so finishing it
 * again pays once, not twice. An office "done" never pays points: only a
 * crew finishing with a photo does.
 *
 * Bound from the page: setStopStatus.bind(null, id, "DONE"). Bound args are
 * reliable for progressive-enhancement submits; a submit button's own
 * name/value is not always forwarded.
 */
export async function setStopStatus(stopId: string, status: string): Promise<void> {
  const by = await staff();
  const p = z.object({ stopId: id, status: z.enum(["PENDING", "DONE", "SKIPPED"]) }).safeParse({ stopId, status });
  if (!p.success) return;
  const prisma = db();
  const stop = await prisma.gamePlanStop.findUnique({ where: { id: p.data.stopId }, select: { id: true, address: true, status: true } });
  if (!stop || stop.status === p.data.status) return;
  if (p.data.status === "PENDING") {
    const r = await reopenStop(prisma, by, stop.id);
    await logCrm(prisma, by, { entityType: "GamePlanStop", entityId: stop.id }, "reopened", `Reopened ${stop.address}${r.voided ? ` and took back ${r.voided} photo award${r.voided === 1 ? "" : "s"}` : ""}`);
  } else {
    await prisma.gamePlanStop.update({ where: { id: stop.id }, data: { status: p.data.status, doneAt: new Date() } });
    await logCrm(prisma, by, { entityType: "GamePlanStop", entityId: stop.id }, p.data.status === "DONE" ? "marked_done" : "marked_skipped", `Marked ${stop.address} ${p.data.status === "DONE" ? "done" : "skipped"} from the office`);
  }
  // A stop that came from the CRM schedule keeps its visit in step.
  try {
    await mirrorStop(prisma, stop.id, by);
  } catch (err) {
    console.error("[game-plan] could not copy the stop to its CRM visit", err);
  }
  revalidateAll();
}

// ---- Points ------------------------------------------------------------------

const awardSchema = z.object({
  memberId: id,
  points: z.coerce.number().int().min(-500).max(500).refine((n) => n !== 0),
  reason: z.string().trim().min(1).max(120),
  note: z.string().trim().max(300).optional().default(""),
  date: day.optional(),
  ruleId: z.string().max(40).optional(),
});

/** Add or deduct points by hand. The entry records who did it. */
export async function awardPoints(formData: FormData): Promise<ActionResult> {
  const by = await staff();
  const parsed = awardSchema.safeParse({
    memberId: formData.get("memberId"),
    points: formData.get("points"),
    reason: formData.get("reason"),
    note: formData.get("note") ?? "",
    date: formData.get("date") || undefined,
    ruleId: formData.get("ruleId") || undefined,
  });
  if (!parsed.success) return fail("Pick a person, a reason and a whole number of points between -500 and 500 (not 0).");
  const out = await awardManual(db(), by, parsed.data);
  revalidateAll();
  return out.ok ? { ok: true } : out;
}

/** Strike a ledger entry out, with a reason. Nothing is ever deleted from the ledger. */
export async function removePointEntry(formData: FormData): Promise<ActionResult> {
  const by = await staff();
  const parsed = z.object({ id, reason: z.string().trim().min(3).max(200) }).safeParse({ id: formData.get("id"), reason: formData.get("reason") });
  if (!parsed.success) return fail("Say why this entry is being removed.");
  const out = await voidPointEntry(db(), by, parsed.data.id, parsed.data.reason);
  revalidateAll();
  return out.ok ? { ok: true } : out;
}

// ---- Leads & issues ----------------------------------------------------------

export async function setLeadStatus(leadId: string, status: string): Promise<void> {
  const by = await staff();
  const p = z.object({ leadId: id, status: z.enum(["NEW", "QUOTED", "WON", "LOST"]) }).safeParse({ leadId, status });
  if (!p.success) return;
  const prisma = db();
  const lead = await prisma.fieldLead.findUnique({ where: { id: p.data.leadId } });
  if (!lead || lead.status === p.data.status) return;
  await prisma.fieldLead.update({ where: { id: lead.id }, data: { status: p.data.status } });
  await logCrm(prisma, by, { entityType: "FieldLead", entityId: lead.id }, "status", `Lead at ${lead.address} marked ${p.data.status.toLowerCase()}`);
  // The first time a lead is marked WON, whoever flagged it gets the upsell
  // bonus (if that rule is on). The ledger pays once per lead however often
  // the status flips; the note check covers bonuses paid before that rule.
  if (p.data.status === "WON" && lead.memberId) {
    const already = await prisma.pointEntry.findFirst({ where: { memberId: lead.memberId, note: `lead:${lead.id}` }, select: { id: true } });
    if (!already) await awardAuto("lead_won", lead.memberId, { key: lead.id, note: `lead:${lead.id}` });
  }
  revalidateAll();
}

export async function setIssueStatus(issueId: string, status: string): Promise<void> {
  const by = await staff();
  const p = z.object({ issueId: id, status: z.enum(["OPEN", "RESOLVED"]) }).safeParse({ issueId, status });
  if (!p.success) return;
  const prisma = db();
  await prisma.fieldIssue.update({ where: { id: p.data.issueId }, data: { status: p.data.status, resolvedAt: p.data.status === "RESOLVED" ? new Date() : null } });
  await logCrm(prisma, by, { entityType: "FieldIssue", entityId: p.data.issueId }, "status", `Issue marked ${p.data.status.toLowerCase()}`);
  revalidateAll();
}

// ---- Team --------------------------------------------------------------------

const rank = z.enum(RANKS as unknown as [CrewRank, ...CrewRank[]]);
const pinField = z.string().transform((s) => s.replace(/\D/g, ""));

export async function createCrew(formData: FormData): Promise<void> {
  const by = await staff();
  const p = z.object({ name: z.string().trim().min(1).max(60) }).safeParse({ name: formData.get("name") });
  if (!p.success) return;
  const crew = await db().crew.create({ data: { name: p.data.name } });
  await logCrm(db(), by, { entityType: "Crew", entityId: crew.id }, "created", `Created crew ${crew.name}`);
  revalidateAll();
}

export async function updateCrew(formData: FormData): Promise<void> {
  const by = await staff();
  const p = z
    .object({ id, name: z.string().trim().min(1).max(60), truck: z.string().trim().max(40) })
    .safeParse({ id: formData.get("id"), name: formData.get("name"), truck: formData.get("truck") ?? "" });
  if (!p.success) return;
  const active = formData.get("active") === "on";
  const before = await db().crew.findUnique({ where: { id: p.data.id }, select: { name: true, active: true } });
  if (!before) return;
  await db().crew.update({ where: { id: p.data.id }, data: { name: p.data.name, truck: p.data.truck || null, active } });
  await logCrm(db(), by, { entityType: "Crew", entityId: p.data.id }, "updated", `Updated crew ${p.data.name}${before.active !== active ? (active ? " (switched on)" : " (switched off: its people can no longer sign in)") : ""}`);
  revalidateAll();
}

/** Set or reset one person's PIN. An empty PIN removes their access. Either way they are signed out everywhere at once. */
export async function setMemberPin(formData: FormData): Promise<ActionResult> {
  const by = await staff();
  const p = z.object({ id, pin: pinField }).safeParse({ id: formData.get("id"), pin: String(formData.get("pin") ?? "") });
  if (!p.success) return fail("Bad request.");
  const out = p.data.pin === "" ? await members.revokeAccess(db(), by, p.data.id) : await members.setPin(db(), by, p.data.id, p.data.pin);
  revalidateAll();
  revalidatePath(`/admin/game-plan/team/${p.data.id}`);
  return out;
}

/** "Sign out everywhere", "Unlock" and "Remove access" for one person. */
export async function memberSecurity(memberId: string, what: "sign_out" | "unlock" | "revoke"): Promise<ActionResult> {
  const by = await staff();
  const p = z.object({ memberId: id, what: z.enum(["sign_out", "unlock", "revoke"]) }).safeParse({ memberId, what });
  if (!p.success) return fail("Bad request.");
  const fn = p.data.what === "sign_out" ? members.signOutEverywhere : p.data.what === "unlock" ? members.unlock : members.revokeAccess;
  const out = await fn(db(), by, p.data.memberId);
  revalidateAll();
  revalidatePath(`/admin/game-plan/team/${p.data.memberId}`);
  return out;
}

export type LinkResult = { ok: true; url: string; expires: string } | { ok: false; error: string };

/**
 * Makes a one-time link that sets one phone up for one person. The link is
 * shown once, here; only a fingerprint of it is stored. It works for a week
 * and replaces any link made for them before.
 */
export async function createSignInLink(memberId: string): Promise<LinkResult> {
  const by = await staff();
  const p = id.safeParse(memberId);
  if (!p.success) return fail("Bad request.");
  const made = await createEnrollment(db(), by, p.data);
  if (!made) return fail("That person isn't active.");
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "";
  const proto = h.get("x-forwarded-proto") ?? "https";
  revalidatePath(`/admin/game-plan/team/${p.data}`);
  return { ok: true, url: `${proto}://${host}/crew/join?t=${made.token}`, expires: made.expiresAt.toISOString() };
}

export async function addMember(formData: FormData): Promise<void> {
  const by = await staff();
  const p = z
    .object({ crewId: id, name: z.string().trim().min(1).max(60), title: z.string().trim().max(60), rank, pin: pinField })
    .safeParse({ crewId: formData.get("crewId"), name: formData.get("name"), title: formData.get("title") ?? "", rank: formData.get("rank") ?? "TECHNICIAN", pin: String(formData.get("pin") ?? "") });
  if (!p.success) return;
  const prisma = db();
  const m = await prisma.crewMember.create({ data: { crewId: p.data.crewId, name: p.data.name, title: p.data.title || null, rank: p.data.rank } });
  await logCrm(prisma, by, { entityType: "CrewMember", entityId: m.id }, "created", `Added ${m.name} (${p.data.rank.toLowerCase().replace(/_/g, " ")})`);
  if (p.data.pin) {
    const set = await members.setPin(prisma, by, m.id, p.data.pin);
    // The person is added either way; the page shows "no PIN" beside them.
    if (!set.ok) console.warn("[game-plan] new member added without a PIN:", set.error);
  }
  revalidateAll();
}

export async function updateMember(formData: FormData): Promise<void> {
  const by = await staff();
  const p = z
    .object({ id, crewId: id, name: z.string().trim().min(1).max(60), title: z.string().trim().max(60), phone: z.string().trim().max(30), rank })
    .safeParse({ id: formData.get("id"), crewId: formData.get("crewId"), name: formData.get("name"), title: formData.get("title") ?? "", phone: formData.get("phone") ?? "", rank: formData.get("rank") ?? "TECHNICIAN" });
  if (!p.success) return;
  const active = formData.get("active") === "on";
  const prisma = db();
  const before = await prisma.crewMember.findUnique({ where: { id: p.data.id }, select: { name: true, rank: true, crewId: true, active: true } });
  if (!before) return;
  // Moving crews, a new position or switching someone off all change what
  // they may see, so every open session ends and they sign in again.
  const access = before.rank !== p.data.rank || before.crewId !== p.data.crewId || before.active !== active;
  await prisma.crewMember.update({
    where: { id: p.data.id },
    data: { name: p.data.name, crewId: p.data.crewId, active, title: p.data.title || null, phone: p.data.phone || null, rank: p.data.rank, ...(access ? { sessionVersion: { increment: 1 } } : {}) },
  });
  const changes = [
    before.name !== p.data.name ? `renamed from ${before.name}` : "",
    before.rank !== p.data.rank ? `position ${before.rank.toLowerCase().replace(/_/g, " ")} to ${p.data.rank.toLowerCase().replace(/_/g, " ")}` : "",
    before.crewId !== p.data.crewId ? "moved crew" : "",
    before.active !== active ? (active ? "switched on" : "switched off") : "",
  ].filter(Boolean);
  await logCrm(prisma, by, { entityType: "CrewMember", entityId: p.data.id }, before.rank !== p.data.rank ? "role_changed" : "updated", `Updated ${p.data.name}${changes.length ? `: ${changes.join(", ")}` : ""}`);
  revalidateAll();
  revalidatePath(`/admin/game-plan/team/${p.data.id}`);
}

export async function saveRule(formData: FormData): Promise<void> {
  const by = await staff();
  const p = z
    .object({ id: z.string().max(40), label: z.string().trim().min(1).max(80), points: z.coerce.number().int().min(-500).max(500) })
    .safeParse({ id: String(formData.get("id") ?? ""), label: formData.get("label"), points: formData.get("points") });
  if (!p.success) return;
  const active = formData.get("active") === "on";
  const prisma = db();
  if (p.data.id) {
    const before = await prisma.pointRule.findUnique({ where: { id: p.data.id }, select: { points: true, active: true } });
    if (!before) return;
    await prisma.pointRule.update({ where: { id: p.data.id }, data: { label: p.data.label, points: p.data.points, active } });
    await logCrm(prisma, by, { entityType: "PointRule", entityId: p.data.id }, "updated", `Point rule "${p.data.label}": ${before.points} to ${p.data.points} points, ${active ? "on" : "off"}`);
  } else {
    const count = await prisma.pointRule.count();
    const rule = await prisma.pointRule.create({ data: { label: p.data.label, points: p.data.points, sortOrder: count + 1 } });
    await logCrm(prisma, by, { entityType: "PointRule", entityId: rule.id }, "created", `New point rule "${rule.label}" worth ${rule.points}`);
  }
  revalidateAll();
}

export async function deleteRule(formData: FormData): Promise<void> {
  const by = await staff();
  const p = id.safeParse(formData.get("id"));
  if (!p.success) return;
  const prisma = db();
  const rule = await prisma.pointRule.findUnique({ where: { id: p.data } });
  if (!rule || rule.autoKey) return; // auto rules can be switched off, not deleted
  // Entries already paid under this rule keep their points and their reason text.
  await prisma.pointRule.delete({ where: { id: p.data } });
  await logCrm(prisma, by, { entityType: "PointRule", entityId: p.data }, "deleted", `Deleted point rule "${rule.label}" (${rule.points})`);
  revalidateAll();
}

export async function savePlanDefaults(formData: FormData): Promise<void> {
  const by = await staff();
  const map: Record<string, string> = {
    gearDefault: "gear",
    qualityStandard: "quality",
    endOfDayDefault: "endOfDay",
    missionDefault: "mission",
    contactDefault: "contact",
    tomorrowDrop: "tomorrowDrop",
  };
  for (const [key, field] of Object.entries(map)) {
    const v = String(formData.get(field) ?? "").trim().slice(0, 2000);
    await setCrewSetting(key, v);
  }
  await logCrm(db(), by, { entityType: "CrewSetting", entityId: "planDefaults" }, "updated", "Changed the daily plan defaults");
  revalidateAll();
}

export async function saveSeasonStart(formData: FormData): Promise<void> {
  const by = await staff();
  const p = day.safeParse(String(formData.get("seasonStart") ?? ""));
  if (!p.success) return;
  await setCrewSetting("seasonStart", p.data);
  await logCrm(db(), by, { entityType: "CrewSetting", entityId: "seasonStart" }, "updated", `Season now counts points from ${p.data}`);
  revalidateAll();
}

// ---- Security switches (owner only) -------------------------------------------

/** New phones need a one-time sign-in link. Off: any phone can sign in with a PIN alone (throttled). */
export async function setRequireLink(on: boolean): Promise<ActionResult> {
  const by = await staff("owner");
  const p = z.boolean().safeParse(on);
  if (!p.success) return fail("Bad request.");
  if (p.data) {
    // Switching this on with nobody set up would lock every crew out at 6 AM.
    const prisma = db();
    const [people, linked] = await Promise.all([
      prisma.crewMember.count({ where: { active: true, pinHash: { not: null }, crew: { active: true } } }),
      prisma.crewEnrollment.findMany({ where: { usedAt: { not: null } }, select: { memberId: true }, distinct: ["memberId"] }),
    ]);
    if (people > 0 && linked.length === 0) return fail("Nobody has set a phone up with a sign-in link yet. Hand out the links first, then switch this on.");
  }
  await setCrewSetting(SETTING_REQUIRE_LINK, p.data ? "1" : "0");
  await logCrm(db(), by, { entityType: "CrewSetting", entityId: SETTING_REQUIRE_LINK }, "updated", `New phones ${p.data ? "now need a sign-in link" : "can sign in with a PIN alone again"}`);
  revalidateAll();
  return { ok: true };
}

export type PhotoSwitchResult = { ok: boolean; error?: string; test?: PhotoSelfTest };

/** Checks, on the real storage account, that a private photo can be stored, read by link only, and deleted. Changes nothing. */
export async function testPhotoStorage(): Promise<PhotoSwitchResult> {
  await staff("owner");
  const test = await testPrivateStorage();
  return { ok: test.ok, test };
}

/**
 * Private crew photos. Switching it on runs the storage test first and
 * refuses if any step fails, so photos never start going somewhere that
 * cannot show them back. Photos taken before the switch stay where they are.
 */
export async function setPrivatePhotos(on: boolean): Promise<PhotoSwitchResult> {
  const by = await staff("owner");
  const p = z.boolean().safeParse(on);
  if (!p.success) return { ok: false, error: "Bad request." };
  let test: PhotoSelfTest | undefined;
  if (p.data) {
    test = await testPrivateStorage();
    if (!test.ok) return { ok: false, error: "The storage test failed, so private photos stay off. Nothing changed.", test };
  }
  await setCrewSetting(SETTING_PRIVATE_PHOTOS, p.data ? "1" : "0");
  await logCrm(db(), by, { entityType: "CrewSetting", entityId: SETTING_PRIVATE_PHOTOS }, "updated", `Private crew photos switched ${p.data ? "on" : "off"}`);
  revalidateAll();
  return { ok: true, test };
}
