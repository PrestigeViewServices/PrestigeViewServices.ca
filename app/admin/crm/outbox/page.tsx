import Link from "next/link";
import { MailCheck } from "lucide-react";
import { getDb } from "@/lib/db";
import { NotConfigured } from "@/components/admin/not-configured";
import { AutoRefresh } from "@/components/admin/game-plan/auto-refresh";
import { Badge, PageHeader, Panel, adminBtn } from "@/components/admin/page-header";
import { ActionForm, SubmitButton } from "@/components/admin/crm/action-form";
import { chip, chipOn } from "@/components/admin/crm/styles";
import { requeueMessageAction } from "@/app/admin/crm/quote-actions";
import { getCrmActor } from "@/lib/crm/access";
import { dayTime } from "@/lib/crm/format";
import { messagingMode } from "@/lib/crm/messaging";

export const dynamic = "force-dynamic";
export const metadata = { title: "Message outbox" };

const LABEL: Record<string, string> = { queued: "Waiting to send", sending: "Stuck part-way", sent: "Sent to the client", test: "Test only", skipped: "Not sent", failed: "Failed" };
const BADGE: Record<string, string> = {
  sent: "border-emerald-400/30 bg-emerald-400/10 text-emerald-200",
  test: "border-amber-400/30 bg-amber-400/10 text-amber-200",
  queued: "border-sky-400/30 bg-sky-400/10 text-sky-200",
  failed: "border-rose-400/30 bg-rose-400/10 text-rose-200",
  skipped: "border-rose-400/30 bg-rose-400/10 text-rose-200",
  sending: "border-rose-400/30 bg-rose-400/10 text-rose-200",
};
const KIND: Record<string, string> = { quote_sent: "Quote", quote_followup: "Quote follow-up" };
const FILTERS = [
  { key: "all", label: "Everything" },
  { key: "problem", label: "Needs a look" },
  { key: "queued", label: "Waiting" },
  { key: "sent", label: "Sent to clients" },
  { key: "test", label: "Test only" },
];

/** Every text and email the CRM has written, and exactly what happened to each one. */
export default async function OutboxPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const db = getDb();
  if (!db) return <NotConfigured service="Database" reason="The CRM needs the database." envVars={["DATABASE_URL"]} />;
  const actor = await getCrmActor();
  const owner = actor?.kind === "owner";
  const raw = (await searchParams).show;
  const show = FILTERS.some((f) => f.key === raw) ? (raw as string) : "all";
  const where = show === "problem" ? { status: { in: ["failed", "skipped", "sending"] } } : show === "all" ? {} : { status: show };
  const [rows, mode, problems] = await Promise.all([
    db.crmOutbox.findMany({ where, orderBy: { createdAt: "desc" }, take: 100 }),
    messagingMode(db),
    db.crmOutbox.count({ where: { status: { in: ["failed", "skipped", "sending"] } } }),
  ]);

  return (
    <div className="max-w-4xl space-y-5">
      <AutoRefresh seconds={30} />
      <PageHeader
        title="Message outbox"
        description="Every text and email the CRM wrote, and what happened to it"
        meta={<Badge cls={mode === "live" ? BADGE.sent : BADGE.test}>{mode === "live" ? "Messaging is live" : "Test mode"}</Badge>}
        actions={owner ? <Link href="/admin/crm/settings" className={adminBtn.secondary}>Messaging settings</Link> : undefined}
      />

      {mode === "test" && (
        <p className="rounded-lg border border-amber-400/20 bg-amber-400/[0.06] p-3 text-[12.5px] text-amber-100">
          Test mode: nothing below reached a client. Each message was sent to the owner instead, marked TEST, so you can check the wording.
        </p>
      )}

      <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
        {FILTERS.map((f) => (
          <Link key={f.key} href={f.key === "all" ? "/admin/crm/outbox" : `/admin/crm/outbox?show=${f.key}`} className={show === f.key ? chipOn : chip}>
            {f.label}
            {f.key === "problem" && problems > 0 && <span className="tabular-nums text-rose-300">{problems}</span>}
          </Link>
        ))}
      </div>

      {rows.length === 0 ? (
        <Panel>
          <div className="flex flex-col items-center gap-3 py-10 text-center">
            <MailCheck className="h-8 w-8 text-slate-600" />
            <p className="text-[14px] text-slate-300">{show === "problem" ? "Nothing needs a look." : "No messages yet."}</p>
          </div>
        </Panel>
      ) : (
        <ul className="space-y-2">
          {rows.map((m) => (
            <li key={m.id} className="rounded-xl border border-white/[0.07] bg-[#0E1322] p-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[13.5px] font-medium text-white">{KIND[m.kind] ?? m.kind} by {m.channel === "sms" ? "text" : "email"}</span>
                <Badge cls={BADGE[m.status]}>{LABEL[m.status] ?? m.status}</Badge>
                <span className="text-[12px] text-slate-500">{dayTime(m.sentAt ?? m.createdAt)}</span>
              </div>
              <p className="mt-1 break-all text-[12.5px] text-slate-400">
                Written for {m.toAddress}
                {m.status === "test" && (m.deliveredTo ? `. Actually delivered to ${m.deliveredTo}.` : ". Not delivered to anyone.")}
                {m.createdByName ? ` · ${m.createdByName}` : ""}
              </p>
              {m.detail && <p className="mt-1 text-[12.5px] text-slate-300">{m.detail}</p>}
              <details className="mt-1.5">
                <summary className="cursor-pointer text-[12px] text-slate-500 hover:text-white">Show the message</summary>
                {m.subject && <p className="mt-2 text-[12.5px] font-medium text-slate-200">{m.subject}</p>}
                <p className="mt-1 whitespace-pre-wrap break-words rounded-md bg-black/25 p-2.5 text-[12.5px] text-slate-300">{m.body}</p>
              </details>
              <div className="mt-1.5 flex flex-wrap items-center gap-2">
                {m.entityType === "CrmQuote" && m.entityId && <Link href={`/admin/crm/quotes/${m.entityId}`} className="text-[12px] text-slate-400 underline hover:text-white">Open the quote</Link>}
                {owner && ["failed", "skipped", "sending"].includes(m.status) && (
                  <ActionForm action={requeueMessageAction} confirm={m.status === "sending" ? "This one stopped part-way, so it may already have gone. Send it again anyway?" : "Try sending this again?"}>
                    <input type="hidden" name="id" value={m.id} />
                    <SubmitButton className={adminBtn.secondary + " h-8"}>Try again</SubmitButton>
                  </ActionForm>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
