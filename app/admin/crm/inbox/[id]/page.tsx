import Link from "next/link";
import { notFound } from "next/navigation";
import { CalendarClock, Check, ChevronLeft, UserPlus } from "lucide-react";
import { getDb } from "@/lib/db";
import { NotConfigured } from "@/components/admin/not-configured";
import { AutoRefresh } from "@/components/admin/game-plan/auto-refresh";
import { Badge, PageHeader, Panel, adminBtn } from "@/components/admin/page-header";
import { ActionForm, SubmitButton } from "@/components/admin/crm/action-form";
import { ReplyBox } from "@/components/admin/crm/reply-box";
import { btnGhost, CONSENT_BADGE, hint, input, label, textarea } from "@/components/admin/crm/styles";
import { clearReplyAction, linkThreadAction, logIncomingAction, threadAction } from "@/app/admin/crm/message-actions";
import { getCrmActor } from "@/lib/crm/access";
import { clientName, SMS_CONSENT_LABEL, type SmsConsent } from "@/lib/crm/client-shared";
import { dayTime } from "@/lib/crm/format";
import { messageKindLabel as kindLabel } from "@/lib/crm/message-shared";
import { formatPhone } from "@/lib/crm/phone";
import { torontoDay } from "@/lib/crm/quote-shared";
import { dayShort, windowLabel } from "@/lib/crm/schedule-shared";

export const dynamic = "force-dynamic";
export const metadata = { title: "Conversation" };

const STATUS: Record<string, { text: string; cls: string }> = {
  sent: { text: "Sent", cls: "text-emerald-300" },
  test: { text: "Test only, the client did not get this", cls: "text-amber-300" },
  queued: { text: "Waiting to send", cls: "text-sky-300" },
  sending: { text: "Stuck part-way, check the outbox", cls: "text-rose-300" },
  failed: { text: "Not sent", cls: "text-rose-300" },
  skipped: { text: "Not sent", cls: "text-rose-300" },
};

type Item = { id: string; at: Date; side: "in" | "out" | "note"; channel: string; who: string; subject: string | null; body: string; status?: string | null; detail?: string | null; auto?: string };

export default async function ThreadPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const db = getDb();
  if (!db) return <NotConfigured service="Database" reason="The CRM needs the database." envVars={["DATABASE_URL"]} />;
  const { id } = await params;
  const q = String((await searchParams).q ?? "").trim().slice(0, 80);
  const actor = await getCrmActor();
  const thread = await db.crmThread.findUnique({
    where: { id },
    include: {
      customer: { select: { id: true, firstName: true, lastName: true, companyName: true, email: true, phone: true, smsConsent: true } },
      messages: { orderBy: { createdAt: "asc" }, take: 300 },
    },
  });
  if (!thread) notFound();
  // Opening a conversation reads it.
  if (thread.unread) await db.crmThread.update({ where: { id }, data: { unread: false } }).catch(() => {});

  const c = thread.customer;
  const today = torontoDay();
  const outboxIds = thread.messages.map((m) => m.outboxId).filter((x): x is string => !!x);
  const [linked, automatic, visits, saved, staff, matches] = await Promise.all([
    outboxIds.length ? db.crmOutbox.findMany({ where: { id: { in: outboxIds } }, select: { id: true, status: true, detail: true } }) : [],
    c ? db.crmOutbox.findMany({ where: { customerId: c.id, id: { notIn: outboxIds } }, orderBy: { createdAt: "desc" }, take: 60 }) : [],
    c ? db.crmVisit.findMany({ where: { customerId: c.id, date: { gte: today }, status: { in: ["scheduled", "on_my_way", "in_progress"] } }, orderBy: { date: "asc" }, take: 4, select: { id: true, date: true, title: true, windowStart: true, windowEnd: true, clientReply: true } }) : [],
    db.crmSavedReply.findMany({ orderBy: [{ sortOrder: "asc" }, { title: "asc" }], take: 50, select: { id: true, title: true, body: true } }),
    db.adminCredential.findMany({ select: { name: true, email: true } }).catch(() => [] as { name: string | null; email: string }[]),
    !c && q ? db.customer.findMany({ where: { OR: [{ firstName: { contains: q, mode: "insensitive" } }, { lastName: { contains: q, mode: "insensitive" } }, { companyName: { contains: q, mode: "insensitive" } }, { phone: { contains: q } }] }, take: 8, orderBy: { lastName: "asc" }, select: { id: true, firstName: true, lastName: true, companyName: true, phone: true } }) : [],
  ]);
  const statusOf = new Map(linked.map((o) => [o.id, o]));

  const items: Item[] = [
    ...thread.messages.map((m): Item => {
      const o = m.outboxId ? statusOf.get(m.outboxId) : null;
      return { id: m.id, at: m.createdAt, side: m.direction as Item["side"], channel: m.channel, who: m.direction === "in" ? (m.authorName ?? (c ? c.firstName : "Client")) : (m.authorName ?? "Staff"), subject: m.subject, body: m.body, status: o?.status, detail: o?.detail };
    }),
    ...automatic.map((o): Item => ({ id: o.id, at: o.sentAt ?? o.createdAt, side: "out", channel: o.channel, who: o.createdByName ?? "Automatic", subject: o.subject, body: o.body, status: o.status, detail: o.detail, auto: kindLabel(o.kind) })),
  ].sort((a, b) => a.at.getTime() - b.at.getTime());

  const who = c ? clientName(c) : formatPhone(thread.phone) || "Unknown number";
  const wants = visits.filter((v) => v.clientReply === "reschedule");
  const names = [...new Set([actor?.name, ...staff.map((s) => s.name || s.email)].filter((x): x is string => !!x))];
  const lastIn = [...thread.messages].reverse().find((m) => m.direction === "in");
  const blocked = {
    sms: !c ? "This number is not linked to a client yet. Link it below (or add them as a client) before replying by text."
      : !c.phone ? "There is no phone number on file for this client."
      : c.smsConsent === "revoked" ? "This client replied STOP, so no texts can be sent. Email or call instead. Texts resume if they reply START."
      : c.smsConsent !== "granted" ? "This client has not agreed to texts yet. Record their consent on the client page first."
      : null,
    email: !c ? "Link this conversation to a client to send an email." : !c.email ? "There is no email on file for this client." : null,
  };
  const start = !blocked.sms && (lastIn?.channel ?? "sms") === "sms" ? "sms" : !blocked.email ? "email" : !blocked.sms ? "sms" : "note";

  return (
    <div className="max-w-3xl space-y-4">
      <AutoRefresh seconds={15} />
      <Link href="/admin/crm/inbox" className="inline-flex items-center gap-1 text-[12.5px] text-slate-400 hover:text-white"><ChevronLeft className="h-3.5 w-3.5" /> Inbox</Link>
      <PageHeader
        title={who}
        description={c ? [formatPhone(c.phone), c.email].filter(Boolean).join(" · ") || "No phone or email on file" : "A text from a number that is not on any client's file"}
        meta={
          <>
            {c && <Badge cls={CONSENT_BADGE[c.smsConsent]}>{SMS_CONSENT_LABEL[c.smsConsent as SmsConsent] ?? c.smsConsent}</Badge>}
            {thread.status === "closed" && <Badge cls="border-white/10 bg-white/[0.04] text-slate-400">Closed</Badge>}
            {thread.assignedTo && <Badge cls="border-white/10 bg-white/[0.04] text-slate-300">{thread.assignedTo}</Badge>}
          </>
        }
        actions={c ? <Link href={`/admin/crm/clients/${c.id}`} className={adminBtn.secondary}>Client page</Link> : undefined}
      />

      {(thread.flag === "reschedule" || wants.length > 0) && (
        <div className="rounded-xl border border-rose-400/30 bg-rose-400/[0.07] p-3">
          <p className="flex items-center gap-2 text-[13.5px] font-semibold text-rose-100"><CalendarClock className="h-4 w-4" /> {c?.firstName ?? "This client"} asked for a new time</p>
          {wants.length > 0 ? (
            <ul className="mt-2 space-y-2">
              {wants.map((v) => (
                <li key={v.id} className="flex flex-wrap items-center justify-between gap-2 text-[13px] text-rose-50">
                  <span>{v.title}, {v.date ? dayShort(v.date) : "no day"}{windowLabel(v.windowStart, v.windowEnd) ? `, ${windowLabel(v.windowStart, v.windowEnd)}` : ""}</span>
                  <span className="flex gap-2">
                    <Link href={`/admin/crm/schedule?view=day&d=${v.date}`} className={adminBtn.secondary}>Open that day</Link>
                    <Link href={`/admin/crm/visits/${v.id}`} className={adminBtn.secondary}>Open visit</Link>
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-1 text-[12.5px] text-rose-100/80">The visit has since been moved or closed.</p>
          )}
          <p className="mt-2 text-[12px] text-rose-100/70">Agree a new time with them, then move the visit on the schedule. Moving it clears this.</p>
          {thread.flag === "reschedule" && (
            <ActionForm action={threadAction} quiet className="mt-2">
              <input type="hidden" name="threadId" value={thread.id} /><input type="hidden" name="op" value="clear_flag" />
              <SubmitButton className={btnGhost}><Check className="h-3.5 w-3.5" /> Mark as dealt with</SubmitButton>
            </ActionForm>
          )}
        </div>
      )}

      {!c && (
        <Panel title="Who is this?" icon={<UserPlus className="h-4 w-4 text-slate-500" />} subtitle="Link these texts to a client so you can reply and keep the history on their file">
          <form className="flex gap-2" action={`/admin/crm/inbox/${thread.id}`}>
            <label className="sr-only" htmlFor="link-q">Search clients by name or phone</label>
            <input id="link-q" name="q" defaultValue={q} className={input} placeholder="Search clients by name or phone" />
            <button type="submit" className={adminBtn.secondary}>Search</button>
          </form>
          {q && (matches.length === 0 ? (
            <p className="mt-3 text-[13px] text-slate-400">No client matches &ldquo;{q}&rdquo;. <Link href="/admin/crm/clients/new" className="text-sky-300 underline">Add them as a new client</Link>, then come back and link.</p>
          ) : (
            <ul className="mt-3 divide-y divide-white/[0.05]">
              {matches.map((m) => (
                <li key={m.id} className="flex items-center justify-between gap-2 py-2 text-[13px]">
                  <span className="text-slate-200">{clientName(m)} <span className="text-slate-500">{formatPhone(m.phone)}</span></span>
                  <ActionForm action={linkThreadAction} confirm={`Link these texts to ${clientName(m)}?`} quiet>
                    <input type="hidden" name="threadId" value={thread.id} /><input type="hidden" name="customerId" value={m.id} />
                    <SubmitButton className={adminBtn.secondary}>Link</SubmitButton>
                  </ActionForm>
                </li>
              ))}
            </ul>
          ))}
        </Panel>
      )}

      {visits.length > 0 && wants.length === 0 && (
        <p className="text-[12.5px] text-slate-400">
          Next visit: <Link href={`/admin/crm/visits/${visits[0].id}`} className="text-sky-300 hover:underline">{visits[0].title}, {visits[0].date ? dayShort(visits[0].date) : ""}{windowLabel(visits[0].windowStart, visits[0].windowEnd) ? `, ${windowLabel(visits[0].windowStart, visits[0].windowEnd)}` : ""}</Link>
          {visits[0].clientReply === "confirmed" && <span className="ml-1.5 text-emerald-300">· confirmed by the client</span>}
        </p>
      )}

      <section aria-label="Messages" className="space-y-2">
        {items.length === 0 && <p className="rounded-xl border border-white/[0.07] bg-[#0E1322] p-6 text-center text-[13px] text-slate-400">No messages yet. Write the first one below.</p>}
        {items.map((m) => (
          <article key={m.id} className={`flex ${m.side === "in" ? "justify-start" : "justify-end"}`}>
            <div className={`max-w-[88%] rounded-2xl border px-3 py-2 ${m.side === "in" ? "border-white/[0.09] bg-[#131a2c]" : m.side === "note" ? "border-amber-400/25 bg-amber-400/[0.07]" : "border-primary/30 bg-primary/[0.12]"}`}>
              <p className="text-[11.5px] text-slate-400">
                {m.side === "note" ? "Note" : m.channel === "sms" ? "Text" : "Email"} · {m.who}{m.auto ? ` · ${m.auto}` : ""} · {dayTime(m.at)}
              </p>
              {m.subject && <p className="mt-1 text-[13px] font-semibold text-slate-100">{m.subject}</p>}
              <p className="mt-0.5 whitespace-pre-wrap break-words text-[14px] text-slate-100">{m.body}</p>
              {m.status && (
                <p className={`mt-1 text-[11.5px] ${STATUS[m.status]?.cls ?? "text-slate-400"}`}>
                  {STATUS[m.status]?.text ?? m.status}{m.detail && m.status !== "sent" && m.status !== "test" ? `: ${m.detail}` : ""}
                </p>
              )}
            </div>
          </article>
        ))}
      </section>

      <ReplyBox threadId={thread.id} firstName={c?.firstName ?? ""} blocked={blocked} saved={saved} start={start} />

      <Panel title="This conversation">
        <div className="grid gap-4 sm:grid-cols-2">
          <ActionForm action={threadAction}>
            <input type="hidden" name="threadId" value={thread.id} /><input type="hidden" name="op" value="assign" />
            <label className={label} htmlFor="assign-to">Assigned to</label>
            <div className="flex gap-2">
              <select id="assign-to" name="assignedTo" defaultValue={thread.assignedTo ?? ""} className={input}>
                <option value="">Nobody</option>
                {[...new Set([...(thread.assignedTo ? [thread.assignedTo] : []), ...names])].map((n) => <option key={n} value={n}>{n}{n === actor?.name ? " (you)" : ""}</option>)}
              </select>
              <SubmitButton className={adminBtn.secondary}>Save</SubmitButton>
            </div>
          </ActionForm>
          <div className="flex flex-wrap items-end gap-2">
            <ActionForm action={threadAction} quiet>
              <input type="hidden" name="threadId" value={thread.id} /><input type="hidden" name="op" value={thread.status === "closed" ? "open" : "close"} />
              <SubmitButton className={adminBtn.secondary}>{thread.status === "closed" ? "Reopen" : "Close conversation"}</SubmitButton>
            </ActionForm>
            <ActionForm action={threadAction}>
              <input type="hidden" name="threadId" value={thread.id} /><input type="hidden" name="op" value="unread" />
              <SubmitButton className={btnGhost}>Mark unread</SubmitButton>
            </ActionForm>
          </div>
        </div>
        <details className="mt-4 border-t border-white/[0.06] pt-3">
          <summary className="cursor-pointer text-[12.5px] font-medium text-slate-300">Log an email or text that came in somewhere else</summary>
          <ActionForm action={logIncomingAction} resetOnOk className="mt-3">
            <input type="hidden" name="threadId" value={thread.id} />
            <label className={label} htmlFor="log-channel">It came in by</label>
            <select id="log-channel" name="channel" className={input} defaultValue="email"><option value="email">Email</option><option value="sms">Text</option></select>
            <label className={`${label} mt-2`} htmlFor="log-body">What they said</label>
            <textarea id="log-body" name="body" rows={3} className={textarea} required />
            <p className={hint}>Replies to emails you send from here arrive in your normal business mailbox, not in this inbox. Paste one here to keep the conversation complete.</p>
            <SubmitButton className={`${adminBtn.secondary} mt-2`}>Add to the conversation</SubmitButton>
          </ActionForm>
        </details>
      </Panel>

      {wants.length === 0 && visits.some((v) => v.clientReply) && (
        <ActionForm action={clearReplyAction} quiet>
          <input type="hidden" name="visitId" value={visits.find((v) => v.clientReply)!.id} />
          <SubmitButton className={btnGhost}>Clear the client&apos;s &ldquo;confirmed&rdquo; on the next visit</SubmitButton>
        </ActionForm>
      )}
    </div>
  );
}
