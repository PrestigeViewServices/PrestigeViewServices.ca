import Link from "next/link";
import { CalendarClock, Inbox, MessageSquare, StickyNote } from "lucide-react";
import { getDb } from "@/lib/db";
import { NotConfigured } from "@/components/admin/not-configured";
import { AutoRefresh } from "@/components/admin/game-plan/auto-refresh";
import { Badge, PageHeader, Panel, adminBtn } from "@/components/admin/page-header";
import { chip, chipOn } from "@/components/admin/crm/styles";
import { getCrmActor, requireCrm } from "@/lib/crm/access";
import { clientName } from "@/lib/crm/client-shared";
import { ago } from "@/lib/crm/format";
import { inboxCounts } from "@/lib/crm/inbox";
import { INBOX_TAB_LABEL, INBOX_TABS, type InboxTab } from "@/lib/crm/message-shared";
import { messagingMode } from "@/lib/crm/messaging";
import { formatPhone } from "@/lib/crm/phone";
import { moduleSource } from "@/lib/crm/settings";

export const dynamic = "force-dynamic";
export const metadata = { title: "Inbox" };

/** Every conversation with a client: their texts, your replies and staff notes. */
export default async function InboxPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireCrm();
  const db = getDb();
  if (!db) return <NotConfigured service="Database" reason="The CRM needs the database." envVars={["DATABASE_URL"]} />;
  const actor = await getCrmActor();
  const raw = (await searchParams).tab;
  const tab: InboxTab = INBOX_TABS.includes(raw as InboxTab) ? (raw as InboxTab) : "open";
  const where =
    tab === "closed" ? { status: "closed" }
    : tab === "unread" ? { status: "open", unread: true }
    : tab === "mine" ? { status: "open", assignedTo: actor?.name ?? "__nobody__" }
    : tab === "reschedule" ? { status: "open", flag: "reschedule" }
    : { status: "open" };
  const [threads, counts, mode, source] = await Promise.all([
    db.crmThread.findMany({ where, orderBy: [{ unread: "desc" }, { lastAt: "desc" }], take: 100, include: { customer: { select: { id: true, firstName: true, lastName: true, companyName: true } } } }),
    inboxCounts(db),
    messagingMode(db),
    moduleSource(db, "inbox"),
  ]);
  const live = mode === "live" && source === "crm";
  const count: Partial<Record<InboxTab, number>> = { unread: counts.unread, reschedule: counts.reschedule };

  return (
    <div className="max-w-3xl space-y-5">
      <AutoRefresh seconds={20} />
      <PageHeader
        title="Inbox"
        description={`${counts.open} open conversation${counts.open === 1 ? "" : "s"}${counts.unread ? ` · ${counts.unread} unread` : ""}`}
        meta={<Badge cls={live ? "border-emerald-400/30 bg-emerald-400/10 text-emerald-200" : "border-amber-400/30 bg-amber-400/10 text-amber-200"}>{live ? "Replies reach clients" : "Replies are tests"}</Badge>}
        actions={<Link href="/admin/crm/messages" className={adminBtn.secondary}>Reminders and wording</Link>}
      />

      {!live && (
        <p className="rounded-lg border border-amber-400/20 bg-amber-400/[0.06] p-3 text-[12.5px] text-amber-100">
          {mode === "live" ? "Inbox replies are still switched to Jobber in CRM Settings, so a reply you write here goes to the owner as a test, not to the client." : "Test mode: a reply you write here goes to the owner marked TEST, not to the client."} Incoming texts always show here.
        </p>
      )}

      <nav aria-label="Filter conversations" className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
        {INBOX_TABS.map((t) => (
          <Link key={t} href={t === "open" ? "/admin/crm/inbox" : `/admin/crm/inbox?tab=${t}`} className={tab === t ? chipOn : chip} aria-current={tab === t ? "page" : undefined}>
            {INBOX_TAB_LABEL[t]}
            {count[t] ? <span className={t === "reschedule" ? "tabular-nums text-rose-300" : "tabular-nums text-sky-300"}>{count[t]}</span> : null}
          </Link>
        ))}
      </nav>

      {threads.length === 0 ? (
        <Panel>
          <div className="flex flex-col items-center gap-3 py-10 text-center">
            <Inbox className="h-8 w-8 text-slate-600" />
            <p className="text-[14px] text-slate-300">{tab === "open" ? "No conversations yet." : "Nothing here."}</p>
            <p className="max-w-sm text-[12.5px] text-slate-500">A conversation starts when a client texts your business number, or when you press Message on a client&apos;s page.</p>
          </div>
        </Panel>
      ) : (
        <ul className="space-y-2">
          {threads.map((t) => {
            const who = t.customer ? clientName(t.customer) : formatPhone(t.phone) || "Unknown number";
            const Icon = t.lastDirection === "note" ? StickyNote : MessageSquare;
            return (
              <li key={t.id}>
                <Link href={`/admin/crm/inbox/${t.id}`} className={`flex items-start gap-3 rounded-xl border p-3 transition-colors hover:bg-white/[0.04] ${t.unread ? "border-sky-400/30 bg-sky-400/[0.05]" : "border-white/[0.07] bg-[#0E1322]"}`}>
                  <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${t.unread ? "bg-sky-400" : "bg-transparent"}`} aria-hidden />
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className={`text-[14px] ${t.unread ? "font-semibold text-white" : "font-medium text-slate-200"}`}>{who}</span>
                      {t.unread && <span className="sr-only">Unread</span>}
                      {!t.customer && <Badge cls="border-white/10 bg-white/[0.04] text-slate-400">Not a client yet</Badge>}
                      {t.flag === "reschedule" && <Badge cls="border-rose-400/30 bg-rose-400/10 text-rose-200"><CalendarClock className="h-3 w-3" /> Wants a new time</Badge>}
                      {t.assignedTo && <Badge cls="border-white/10 bg-white/[0.04] text-slate-300">{t.assignedTo}</Badge>}
                    </span>
                    <span className="mt-0.5 flex items-center gap-1.5 text-[12.5px] text-slate-400">
                      <Icon className="h-3.5 w-3.5 shrink-0 text-slate-600" />
                      <span className="truncate">{t.lastDirection === "out" ? "You: " : t.lastDirection === "note" ? "Note: " : ""}{t.lastPreview ?? "No messages yet"}</span>
                    </span>
                  </span>
                  <span className="shrink-0 text-[11.5px] text-slate-500">{ago(t.lastAt)}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
