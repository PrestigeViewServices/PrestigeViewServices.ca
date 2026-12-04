import { NextResponse, type NextRequest } from "next/server";
import { getDb } from "@/lib/db";
import { SYSTEM_ACTOR } from "@/lib/crm/activity";
import { cronJobberImport } from "@/lib/crm/jobber-import";
import { extendRecurringJobs } from "@/lib/crm/jobs";
import { deliverDue } from "@/lib/crm/messaging";
import { runQuoteFollowUps } from "@/lib/crm/quotes";
import { runVisitReminders } from "@/lib/crm/reminders";

export const runtime = "nodejs";
export const maxDuration = 300;
export const dynamic = "force-dynamic";

/**
 * Daily CRM housekeeping (see vercel.json), at 10 a.m. Toronto time in
 * winter and 11 a.m. in summer, so texts never land in quiet hours.
 *
 *   1. Queue the quote follow-ups and visit reminders that have come due
 *      (each off unless the owner switched it on), then deliver everything
 *      waiting in the outbox. All idempotent: running this twice sends
 *      nothing twice.
 *   2. Top up the visits of repeating jobs so the schedule always reaches
 *      about ten weeks ahead. Never makes the same visit twice.
 *   3. Refresh the copy of Jobber's data, once the first import has been run
 *      by hand.
 *
 * Each step is reported on its own, so one failing never hides the others.
 * Vercel calls this with `Authorization: Bearer ${CRON_SECRET}`.
 */
export async function GET(req: NextRequest) {
  const secret = (process.env.CRON_SECRET ?? "").trim();
  const auth = req.headers.get("authorization") ?? "";
  if (!secret || auth !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const db = getDb();
  if (!db) return NextResponse.json({ ok: false, reason: "DB not configured" });
  const step = async <T,>(run: () => Promise<T>): Promise<T | { failed: string }> => {
    try {
      return await run();
    } catch (err) {
      return { failed: String(err).slice(0, 200) };
    }
  };
  // Messages first: they are quick, and the import can use up the rest of the time.
  const followUps = await step(() => runQuoteFollowUps(db));
  const reminders = await step(() => runVisitReminders(db));
  const outbox = await step(() => deliverDue(db, { limit: 200 }));
  const visits = await step(() => extendRecurringJobs(db, SYSTEM_ACTOR));
  const jobber = await step(async () => {
    const status = await cronJobberImport(db, 200_000);
    return { label: status.label, percent: status.percent, counts: status.state?.counts ?? null };
  });
  // A step failed only when it threw (a string). The outbox also reports a COUNT called "failed", which is not that.
  const failed = [followUps, reminders, outbox, visits, jobber].some((r) => !!r && typeof r === "object" && typeof (r as { failed?: unknown }).failed === "string");
  return NextResponse.json({ ok: !failed, followUps, reminders, outbox, visits, jobber }, { status: failed ? 500 : 200 });
}
