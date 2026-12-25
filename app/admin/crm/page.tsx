import Link from "next/link";
import { LineChart, ListTodo, ArrowRight, BadgeCheck, CircleDollarSign, AlarmClock, ReceiptText, FilePen, MessagesSquare, CalendarClock, CalendarDays, FileText, Inbox, MapPinOff, MessageSquareOff, MessageSquareWarning, Settings, Smartphone, TrendingUp, UserPlus, Users } from "lucide-react";
import { getDb } from "@/lib/db";
import { NotConfigured } from "@/components/admin/not-configured";
import { AutoRefresh } from "@/components/admin/game-plan/auto-refresh";
import { Badge, PageHeader, Panel, adminBtn } from "@/components/admin/page-header";
import { getCrmActor, requireCrm } from "@/lib/crm/access";
import { ago, money } from "@/lib/crm/format";
import { inboxCounts } from "@/lib/crm/inbox";
import { billableByClient, receivables } from "@/lib/crm/invoices";
import { jobberImportStatus } from "@/lib/crm/jobber-import";
import { torontoDay } from "@/lib/crm/quote-shared";
import { addDays, weekStart } from "@/lib/crm/schedule-shared";
import { CRM_MODULES, LIVE_MODULES, MODULE_LABEL, moduleSources } from "@/lib/crm/settings";
import { taskCounts } from "@/lib/crm/tasks";

export const dynamic = "force-dynamic";
export const metadata = { title: "CRM" };

export default async function CrmHomePage() {
  await requireCrm();
  const db = getDb();
  if (!db) return <NotConfigured service="Database" reason="The CRM needs the database." envVars={["DATABASE_URL"]} />;
  const actor = await getCrmActor();
  const owner = actor?.kind === "owner";

  const [active, leads, properties, noPin, noConsent, sources, importStatus, recent, openRequests, unassigned, quoteGroups] = await Promise.all([
    db.customer.count({ where: { status: "active" } }),
    db.customer.count({ where: { status: "lead" } }),
    db.property.count({ where: { archivedAt: null } }),
    db.property.count({ where: { archivedAt: null, lat: null } }),
    db.customer.count({ where: { status: { not: "archived" }, smsConsent: "unknown", phone: { not: null } } }),
    moduleSources(db),
    jobberImportStatus(db),
    db.activityLog.findMany({
      where: { entityType: { in: ["Customer", "Property", "CrmRequest", "CrmQuote", "CrmJob", "CrmVisit", "CrmRoute", "CrmInvoice"] }, actorKind: { in: ["owner", "office", "client", "crew"] } },
      orderBy: { createdAt: "desc" },
      take: 10,
      select: { id: true, entityType: true, entityId: true, summary: true, actorName: true, actorKind: true, createdAt: true },
    }),
    db.crmRequest.count({ where: { status: { in: ["new", "assessment_scheduled"] } } }),
    db.crmRequest.count({ where: { status: { in: ["new", "assessment_scheduled"] }, assignedEmail: null } }),
    db.crmQuote.groupBy({ by: ["status"], _count: true, _sum: { totalCents: true } }),
  ]);
  const [inbox, owed, billable, tasks] = await Promise.all([inboxCounts(db), receivables(db), billableByClient(db), taskCounts(db, torontoDay())]);
  const readyCents = billable.reduce((a, b) => a + b.subtotalCents, 0);
  const moneyTiles = [
    { label: "Owed to you", value: money(owed.openCents) || "$0.00", sub: `${owed.openCount} invoice${owed.openCount === 1 ? "" : "s"} out`, href: "/admin/crm/invoices?show=open", icon: CircleDollarSign, warn: false },
    { label: "Past due", value: money(owed.overdueCents) || "$0.00", sub: owed.overdueCount ? `${owed.overdueCount} to chase` : "Nothing late", href: "/admin/crm/invoices?show=overdue", icon: AlarmClock, warn: owed.overdueCount > 0 },
    { label: "Done, not invoiced", value: money(readyCents) || "$0.00", sub: billable.length ? `${billable.length} client${billable.length === 1 ? "" : "s"} ready to bill` : "All caught up", href: "/admin/crm/invoices/batch", icon: ReceiptText, warn: billable.length > 0 },
    { label: "Draft invoices", value: String(owed.draftCount), sub: owed.draftCount ? "Check and send them" : "None waiting", href: "/admin/crm/invoices?show=draft", icon: FilePen, warn: owed.draftCount > 0 },
  ];
  const today = torontoDay();
  const monday = weekStart(today);
  const live = { notIn: ["cancelled", "skipped"] };
  const [todayAll, todayDone, todayNotSent, needDay, week] = await Promise.all([
    db.crmVisit.count({ where: { date: today, status: live } }),
    db.crmVisit.count({ where: { date: today, status: "completed" } }),
    db.crmVisit.count({ where: { date: today, status: live, OR: [{ crewId: null }, { stop: null }] } }),
    db.crmVisit.count({ where: { job: { status: "active" }, OR: [{ date: null, status: "scheduled" }, { status: "skipped" }] } }),
    db.crmVisit.aggregate({ where: { date: { gte: monday, lte: addDays(monday, 6) }, status: live }, _sum: { subtotalCents: true }, _count: true }),
  ]);
  const schedule = [
    { label: "Visits today", value: String(todayAll), sub: todayAll ? `${todayDone} done` : "Nothing booked", href: `/admin/crm/schedule?view=day&d=${today}`, icon: CalendarDays, warn: false },
    { label: "Not on the crew app today", value: String(todayNotSent), sub: todayNotSent ? "No crew, or the day was not sent" : "All sent", href: `/admin/crm/routes?d=${today}`, icon: Smartphone, warn: todayNotSent > 0 },
    { label: "Visits needing a day", value: String(needDay), sub: needDay ? "Unscheduled or skipped" : "Everything has a day", href: "/admin/crm/schedule", icon: CalendarClock, warn: needDay > 0 },
    { label: "Booked this week", value: money(week._sum.subtotalCents ?? 0), sub: `${week._count} visit${week._count === 1 ? "" : "s"}, before tax`, href: `/admin/crm/schedule?view=week&d=${today}`, icon: TrendingUp, warn: false },
  ];
  const qg = (...ss: string[]) => quoteGroups.filter((g) => ss.includes(g.status)).reduce((a, g) => ({ n: a.n + g._count, cents: a.cents + (g._sum.totalCents ?? 0) }), { n: 0, cents: 0 });
  const waiting = qg("sent", "viewed");
  const approved = qg("approved");
  const changes = qg("changes_requested");
  const pipeline = [
    { label: "Open requests", value: String(openRequests), sub: unassigned ? `${unassigned} not assigned to anyone` : "All assigned", href: "/admin/crm/requests", icon: Inbox, warn: unassigned > 0 },
    { label: "Quotes waiting on clients", value: money(waiting.cents), sub: `${waiting.n} out`, href: "/admin/crm/quotes?status=waiting", icon: FileText, warn: false },
    { label: "Changes requested", value: String(changes.n), sub: changes.n ? "A client is waiting on you" : "None", href: "/admin/crm/quotes?status=changes_requested", icon: MessageSquareWarning, warn: changes.n > 0 },
    { label: "Approved, not a job yet", value: money(approved.cents), sub: approved.n ? `${approved.n} to convert` : "Nothing waiting", href: "/admin/crm/quotes?status=approved", icon: BadgeCheck, warn: approved.n > 0 },
  ];
  const linkFor = (a: { entityType: string; entityId: string }) =>
    a.entityType === "Customer" ? `/admin/crm/clients/${a.entityId}?tab=activity`
    : a.entityType === "CrmRequest" ? `/admin/crm/requests/${a.entityId}`
    : a.entityType === "CrmQuote" ? `/admin/crm/quotes/${a.entityId}`
    : a.entityType === "CrmJob" ? `/admin/crm/jobs/${a.entityId}`
    : a.entityType === "CrmVisit" ? `/admin/crm/visits/${a.entityId}`
    : a.entityType === "CrmInvoice" ? `/admin/crm/invoices/${a.entityId}`
    : a.entityType === "CrmRoute" ? `/admin/crm/routes?crew=${a.entityId.split(":")[0]}&d=${a.entityId.split(":")[1]}`
    : null;
  const last = importStatus.state;

  const tiles = [
    { label: "Active clients", value: active, href: "/admin/crm/clients?status=active", icon: Users },
    { label: "Leads", value: leads, href: "/admin/crm/clients?status=lead", icon: UserPlus },
    { label: "Properties with no map pin", value: noPin, href: "/admin/crm/clients?flag=nopin", icon: MapPinOff, warn: noPin > 0 },
    { label: "Text consent not asked", value: noConsent, href: "/admin/crm/clients?consent=unknown", icon: MessageSquareOff, warn: noConsent > 0 },
  ];

  return (
    <div className="space-y-6">
      <AutoRefresh seconds={30} />
      <PageHeader
        title="CRM"
        description={`${properties.toLocaleString("en-CA")} properties on file`}
        actions={
          <>
            {owner && (
              <Link href="/admin/crm/settings" className={adminBtn.secondary}>
                <Settings className="h-3.5 w-3.5" /> Settings
              </Link>
            )}
            {owner && (
              <Link href="/admin/crm/reports" className={adminBtn.secondary}>
                <LineChart className="h-3.5 w-3.5" /> Reports
              </Link>
            )}
            <Link href="/admin/crm/inbox" className={adminBtn.secondary}>
              <MessagesSquare className="h-3.5 w-3.5" /> Inbox{inbox.unread ? ` (${inbox.unread})` : ""}
            </Link>
            <Link href="/admin/crm/clients" className={adminBtn.primary}>
              Clients <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </>
        }
      />

      {(inbox.unread > 0 || inbox.reschedule > 0 || tasks.overdue + tasks.today > 0) && (
        <div className="flex flex-wrap gap-2">
          {tasks.overdue + tasks.today > 0 && (
            <Link href="/admin/crm/tasks" className={`inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-[13px] font-medium ${tasks.overdue > 0 ? "border-rose-400/30 bg-rose-400/10 text-rose-100 hover:bg-rose-400/15" : "border-amber-400/30 bg-amber-400/10 text-amber-100 hover:bg-amber-400/15"}`}>
              <ListTodo className="h-4 w-4" /> {tasks.overdue > 0 ? `${tasks.overdue} task${tasks.overdue === 1 ? "" : "s"} late` : `${tasks.today} task${tasks.today === 1 ? "" : "s"} due today`}
              {tasks.overdue > 0 && tasks.today > 0 ? `, ${tasks.today} due today` : ""}
            </Link>
          )}
          {inbox.reschedule > 0 && (
            <Link href="/admin/crm/inbox?tab=reschedule" className="inline-flex items-center gap-2 rounded-lg border border-rose-400/30 bg-rose-400/10 px-3 py-2 text-[13px] font-medium text-rose-100 hover:bg-rose-400/15">
              <CalendarClock className="h-4 w-4" /> {inbox.reschedule} client{inbox.reschedule === 1 ? " wants" : "s want"} a new time
            </Link>
          )}
          {inbox.unread > 0 && (
            <Link href="/admin/crm/inbox?tab=unread" className="inline-flex items-center gap-2 rounded-lg border border-amber-400/30 bg-amber-400/10 px-3 py-2 text-[13px] font-medium text-amber-100 hover:bg-amber-400/15">
              <MessagesSquare className="h-4 w-4" /> {inbox.unread} unread conversation{inbox.unread === 1 ? "" : "s"}
            </Link>
          )}
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {pipeline.map((t) => (
          <Link key={t.label} href={t.href} className="rounded-xl border border-white/[0.07] bg-[#0E1322] p-4 transition-colors hover:bg-white/[0.03]">
            <t.icon className={`h-4 w-4 ${t.warn ? "text-amber-300" : "text-slate-500"}`} />
            <p className={`mt-2 text-[24px] font-semibold tabular-nums ${t.warn ? "text-amber-200" : "text-white"}`}>{t.value}</p>
            <p className="text-[12.5px] text-slate-300">{t.label}</p>
            <p className="truncate text-[11.5px] text-slate-500">{t.sub}</p>
          </Link>
        ))}
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {moneyTiles.map((t) => (
          <Link key={t.label} href={t.href} className="rounded-xl border border-white/[0.07] bg-[#0E1322] p-4 transition-colors hover:bg-white/[0.03]">
            <t.icon className={`h-4 w-4 ${t.warn ? "text-amber-300" : "text-slate-500"}`} />
            <p className={`mt-2 text-[24px] font-semibold tabular-nums ${t.warn ? "text-amber-200" : "text-white"}`}>{t.value}</p>
            <p className="text-[12.5px] text-slate-300">{t.label}</p>
            <p className="truncate text-[11.5px] text-slate-500">{t.sub}</p>
          </Link>
        ))}
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {schedule.map((t) => (
          <Link key={t.label} href={t.href} className="rounded-xl border border-white/[0.07] bg-[#0E1322] p-4 transition-colors hover:bg-white/[0.03]">
            <t.icon className={`h-4 w-4 ${t.warn ? "text-amber-300" : "text-slate-500"}`} />
            <p className={`mt-2 text-[24px] font-semibold tabular-nums ${t.warn ? "text-amber-200" : "text-white"}`}>{t.value}</p>
            <p className="text-[12.5px] text-slate-300">{t.label}</p>
            <p className="truncate text-[11.5px] text-slate-500">{t.sub}</p>
          </Link>
        ))}
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {tiles.map((t) => (
          <Link key={t.label} href={t.href} className="rounded-xl border border-white/[0.07] bg-[#0E1322] p-4 transition-colors hover:bg-white/[0.03]">
            <t.icon className={`h-4 w-4 ${t.warn ? "text-amber-300" : "text-slate-500"}`} />
            <p className={`mt-2 text-[26px] font-semibold tabular-nums ${t.warn ? "text-amber-200" : "text-white"}`}>{t.value.toLocaleString("en-CA")}</p>
            <p className="text-[12.5px] text-slate-400">{t.label}</p>
          </Link>
        ))}
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <Panel title="Where things are run from" action={owner ? <Link href="/admin/crm/settings" className="text-[12px] text-slate-400 hover:text-white">Change</Link> : undefined}>
          <ul className="space-y-2">
            {CRM_MODULES.map((m) => (
              <li key={m} className="flex items-center justify-between gap-3 text-[13.5px]">
                <span className="text-slate-200">{MODULE_LABEL[m]}</span>
                {!LIVE_MODULES.includes(m) ? (
                  <Badge>Jobber · CRM version not built yet</Badge>
                ) : sources[m] === "crm" ? (
                  <Badge cls="border-emerald-400/30 bg-emerald-400/10 text-emerald-200">CRM</Badge>
                ) : (
                  <Badge cls="border-sky-400/30 bg-sky-400/10 text-sky-200">Jobber</Badge>
                )}
              </li>
            ))}
          </ul>
          <p className="mt-3 border-t border-white/[0.06] pt-3 text-[12.5px] text-slate-500">
            Jobber import: {last ? `${importStatus.label.toLowerCase()}${last.finishedAt ? `, ${ago(last.finishedAt)}` : ""}` : "not run yet"}
          </p>
        </Panel>

        <Panel title="Latest activity" subtitle="The team, and clients opening or approving quotes">
          {recent.length === 0 ? (
            <p className="text-[13px] text-slate-500">Nothing yet.</p>
          ) : (
            <ul className="space-y-2.5">
              {recent.map((a) => (
                <li key={a.id} className="text-[13px]">
                  {linkFor(a) ? (
                    <Link href={linkFor(a)!} className="text-slate-200 hover:text-white">{a.summary}</Link>
                  ) : (
                    <span className="text-slate-200">{a.summary}</span>
                  )}
                  <p className="text-[12px] text-slate-500">
                    {a.actorKind === "client" && <span className="text-emerald-300">Client · </span>}
                    {a.actorName} · {ago(a.createdAt)}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </div>
  );
}
