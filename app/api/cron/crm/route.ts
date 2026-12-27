import { NextResponse, type NextRequest } from "next/server";
import { getDb } from "@/lib/db";
import { SYSTEM_ACTOR } from "@/lib/crm/activity";
import { runInstallments, runOverdueReminders } from "@/lib/crm/invoices";
import { runDispatchSync } from "@/lib/crm/dispatch-tasks";
import { crmOn } from "@/lib/crm/enabled";
import { cronJobberImport } from "@/lib/crm/jobber-import";
import { extendRecurringJobs } from "@/lib/crm/jobs";
import { deliverDue } from "@/lib/crm/messaging";
import { syncQbo } from "@/lib/crm/qbo";
import { runQuoteFollowUps } from "@/lib/crm/quotes";
import { runVisitReminders } from "@/lib/crm/reminders";
import { cronAuthorized } from "@/lib/cron-auth";

export const runtime = "nodejs";
export const maxDuration = 300;
export const dynamic = "force-dynamic";

/**
 * Daily CRM housekeeping (see vercel.json), at 10 a.m. Toronto time in
 * winter and 11 a.m. in summer, so texts never land in quiet hours.
 *
 *   1. Queue the quote follow-ups, visit reminders and overdue-invoice
 *      reminders that have come due (each off unless the owner switched it
 *      on), then deliver everything waiting in the outbox. All idempotent:
 *      running this twice sends nothing twice.
 *   1b. Draft the invoices for scheduled payments coming due (drafts only,
 *      never sent), and copy sent invoices and payments to QuickBooks when the
 *      owner has switched that on.
 *   2. Top up the visits of repeating jobs so the schedule always reaches
 *      about ten weeks ahead. Never makes the same visit twice.
 *   2b. PVS Dispatch To-do (only when the owner switched it on, and only in
 *      production): record what the crews ticked done there (never completes
 *      a visit or messages a client), send visits coming into the two-week
 *      window, close the ones that left it, and retry the ones that failed.
 *   3. Refresh the copy of Jobber's data, once the first import has been run
 *      by hand.
 *
 * While the CRM is switched off (lib/crm/enabled.ts) only step 3 runs. It
 * reads Jobber and writes nothing back. Two things outside the CRM's own
 * screens rely on the client list it keeps: the Prestige Club referral check
 * (is this friend already a customer?) and the private customer pages, where
 * an invoice paid in Jobber must stop showing as owing. See
 * docs/decisions/crm-removal.md.
 *
 * Each step is reported on its own, so one failing never hides the others.
 * Vercel calls this with `Authorization: Bearer ${CRON_SECRET}`.
 */
export async function GET(req: NextRequest) {
  if (!cronAuthorized(req.headers.get("authorization"))) {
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
  const copyJobber = () =>
    step(async () => {
      const status = await cronJobberImport(db, 200_000);
      return { label: status.label, percent: status.percent, counts: status.state?.counts ?? null };
    });
  if (!crmOn()) {
    const jobber = await copyJobber();
    const broke = "failed" in jobber;
    return NextResponse.json({ ok: !broke, crm: "off", jobber }, { status: broke ? 500 : 200 });
  }
  // Messages first: they are quick, and the import can use up the rest of the time.
  const followUps = await step(() => runQuoteFollowUps(db));
  const reminders = await step(() => runVisitReminders(db));
  const overdue = await step(() => runOverdueReminders(db));
  const outbox = await step(() => deliverDue(db, { limit: 200 }));
  const installments = await step(() => runInstallments(db));
  const quickbooks = await step(() => syncQbo(db, { limit: 40 }));
  const visits = await step(() => extendRecurringJobs(db, SYSTEM_ACTOR));
  const dispatch = await step(() => runDispatchSync(db));
  const jobber = await copyJobber();
  // A step failed only when it threw (a string). The outbox also reports a COUNT called "failed", which is not that.
  const failed = [followUps, reminders, overdue, outbox, installments, quickbooks, visits, dispatch, jobber].some((r) => !!r && typeof r === "object" && typeof (r as { failed?: unknown }).failed === "string");
  return NextResponse.json({ ok: !failed, followUps, reminders, overdue, outbox, installments, quickbooks, visits, dispatch, jobber }, { status: failed ? 500 : 200 });
}
