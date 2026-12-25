import { JOB_STATUS_LABEL, dayShort, recurrenceLabel } from "@/lib/crm/schedule-shared";
import Link from "next/link";
import { notFound } from "next/navigation";
import {
  Briefcase,
  ChevronLeft,
  ExternalLink,
  FileText,
  Inbox,
  ListTodo,
  Lock,
  Mail,
  MapPin,
  MessageSquare,
  PawPrint,
  Pencil,
  Phone,
  Pin,
  Sparkles,
  Trash2,
} from "lucide-react";
import { getDb } from "@/lib/db";
import { NotConfigured } from "@/components/admin/not-configured";
import { AutoRefresh } from "@/components/admin/game-plan/auto-refresh";
import { Badge, PageHeader, Panel, adminBtn } from "@/components/admin/page-header";
import { ActionForm, SubmitButton } from "@/components/admin/crm/action-form";
import { CopyLink } from "@/components/admin/crm/copy-link";
import { FileUploader } from "@/components/admin/crm/file-uploader";
import { PropertyFields } from "@/components/admin/crm/property-fields";
import { TaskAddForm, TaskList } from "@/components/admin/crm/task-list";
import { CONSENT_BADGE, STATUS_BADGE, btnDanger, btnGhost, chip, chipOn, hint, input, label, textarea } from "@/components/admin/crm/styles";
import {
  addMethodAction,
  addNoteAction,
  archiveClientAction,
  archivePropertyAction,
  consentAction,
  deleteAttachmentAction,
  deleteContactAction,
  deleteNoteAction,
  pinNoteAction,
  removeMethodAction,
  saveContactAction,
  savePropertyAction,
} from "@/app/admin/crm/actions";
import { adjustCreditAction, cancelHubLinksAction, createInvoiceAction, invoiceVisitsAction, recordPaymentAction, removeCardAction } from "@/app/admin/crm/invoice-actions";
import { openThreadAction } from "@/app/admin/crm/message-actions";
import { createQuoteAction } from "@/app/admin/crm/quote-actions";
import { getCrmActor, requireCrm } from "@/lib/crm/access";
import { activityFor } from "@/lib/crm/activity";
import { mergeServices, servicesClientHas, servicesInJobberWork, servicesToOffer } from "@/lib/crm/cross-sell";
import { SMS_CONSENT_LABEL, STATUS_LABEL, clientName, type ClientStatus, type SmsConsent } from "@/lib/crm/client-shared";
import { ago, day, dayTime, mapsLink, money, oneLineAddress } from "@/lib/crm/format";
import { INVOICE_BADGE, INVOICE_LABEL, INVOICE_OPEN, METHOD_LABEL, PAYMENT_METHODS, invoiceView } from "@/lib/crm/invoice-shared";
import { creditBalance } from "@/lib/crm/invoices";
import { stagedWorkFor } from "@/lib/crm/jobber-import";
import { JOBBER_KIND_LABEL, summarizeWork, type JobberKind, type WorkSummary } from "@/lib/crm/jobber-map";
import { crmWorkFor, upcomingVisits } from "@/lib/crm/client-work";
import { hubPath, siteOrigin } from "@/lib/crm/links";
import { QUOTE_BADGE, QUOTE_STATUS_LABEL, REQUEST_BADGE, REQUEST_STATUS_LABEL, torontoDay, type QuoteStatus, type RequestStatus } from "@/lib/crm/quote-shared";
import { listCards, stripeConfigured, type SavedCard } from "@/lib/crm/stripe";
import { staffList } from "@/lib/crm/requests";
import { moduleSource } from "@/lib/crm/settings";
import { countTasks, sortTasks } from "@/lib/crm/task-shared";
import { tasksFor } from "@/lib/crm/tasks";

export const dynamic = "force-dynamic";

const TABS = [
  { key: "overview", label: "Overview" },
  { key: "properties", label: "Properties" },
  { key: "work", label: "Work" },
  { key: "tasks", label: "Tasks" },
  { key: "billing", label: "Billing" },
  { key: "messages", label: "Messages" },
  { key: "notes", label: "Notes and files" },
  { key: "activity", label: "Activity" },
] as const;
type TabKey = (typeof TABS)[number]["key"];

const isImage = (t: string | null) => (t ?? "").startsWith("image/");

export default async function ClientPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ tab?: string }>;
}) {
  await requireCrm();
  const db = getDb();
  if (!db) return <NotConfigured service="Database" reason="The CRM needs the database." envVars={["DATABASE_URL"]} />;
  const { id } = await params;
  const tabParam = (await searchParams).tab;
  const tab: TabKey = TABS.some((t) => t.key === tabParam) ? (tabParam as TabKey) : "overview";

  const client = await db.customer.findUnique({
    where: { id },
    include: {
      properties: { orderBy: [{ archivedAt: "asc" }, { createdAt: "asc" }] },
      contacts: { orderBy: { createdAt: "asc" }, include: { methods: true } },
      contactMethods: { where: { contactId: null }, orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }] },
      crmNotes: { orderBy: [{ pinned: "desc" }, { createdAt: "desc" }], take: 100, include: { property: { select: { streetAddress: true } } } },
      attachments: { orderBy: { createdAt: "desc" }, take: 200 },
      leads: { orderBy: { createdAt: "desc" }, take: 20, select: { id: true, status: true, message: true, createdAt: true, source: true } },
    },
  });
  if (!client) notFound();

  const [actor, clientsSource] = await Promise.all([getCrmActor(), moduleSource(db, "clients")]);
  const owner = actor?.kind === "owner";
  const locked = clientsSource === "jobber" && !!client.jobberClientId;
  const name = clientName(client);
  const liveProps = client.properties.filter((p) => !p.archivedAt);
  const extraMethods = client.contactMethods.filter((m) => !m.isPrimary);

  const needWork = tab === "overview" || tab === "work";
  // Work held in the CRM (made here, or brought over from Jobber) plus any Jobber copies not brought over yet.
  const [staged, held] = needWork ? await Promise.all([stagedWorkFor(db, client.jobberClientId), crmWorkFor(db, id)]) : [[], []];
  const jobberWork = staged
    .map((r) => summarizeWork(r.kind as JobberKind, r.data))
    .filter((w): w is WorkSummary => !!w);
  const work: ListedWork[] = [...held, ...jobberWork].sort((a, b) => (b.date ?? "").localeCompare(a.date ?? ""));
  const byKind = (k: JobberKind) => work.filter((w) => w.kind === k);
  const today = torontoDay();
  const upcoming = upcomingVisits(work, today, new Date().toISOString());
  const openQuotes = byKind("quote").filter((q) => /await|sent|draft|changes/.test(q.status ?? ""));
  // Finished work on this client's file: `work` is newest first, so the first one is the latest.
  const visitsDone = byKind("visit").filter((v) => /complet/.test(v.status ?? ""));
  const invoiced = byKind("invoice").filter((i) => !/draft|void/.test(i.status ?? "")).reduce((sum, i) => sum + (i.totalCents ?? 0), 0);
  // Only the Jobber copies: what is owed on CRM invoices is added up below.
  const jobberOwing = jobberWork.filter((w) => w.kind === "invoice").reduce((sum, i) => sum + (i.balanceCents ?? (/(paid|draft|void|bad)/.test(i.status ?? "") ? 0 : i.totalCents ?? 0)), 0);

  // Cross-sell: what they already get (CRM jobs plus work copied from Jobber), and so what to offer next.
  const has = tab === "overview" ? mergeServices(await servicesClientHas(db, id, today), servicesInJobberWork(jobberWork, today)) : [];
  const offer = has.length ? servicesToOffer(has) : [];
  const needMoney = tab === "overview" || tab === "billing";
  const [invoicesSource, crmOwed, credit] = needMoney
    ? await Promise.all([
        moduleSource(db, "invoices"),
        db.crmInvoice.findMany({ where: { customerId: id, status: { in: INVOICE_OPEN } }, select: { totalCents: true, paidCents: true } }).then((rows) => rows.reduce((a, i) => a + Math.max(0, i.totalCents - i.paidCents), 0)),
        creditBalance(db, id),
      ])
    : ["jobber" as const, 0, 0];
  // Once invoicing is run from the CRM, the old Jobber copy no longer counts.
  const owing = crmOwed + (invoicesSource === "crm" ? 0 : jobberOwing);
  const billing =
    tab === "billing"
      ? await Promise.all([
          db.crmInvoice.findMany({ where: { customerId: id }, orderBy: { number: "desc" }, take: 60, select: { id: true, number: true, title: true, kind: true, status: true, totalCents: true, paidCents: true, dueDate: true } }),
          db.crmVisit.findMany({ where: { customerId: id, status: "completed", invoiceId: null, subtotalCents: { gt: 0 }, job: { billing: { not: "fixed" } } }, orderBy: { date: "asc" }, take: 100, select: { id: true, subtotalCents: true } }),
          db.crmCreditEntry.findMany({ where: { customerId: id }, orderBy: { createdAt: "desc" }, take: 12 }),
          db.crmPayment.findMany({ where: { customerId: id }, orderBy: { receivedAt: "desc" }, take: 12, select: { id: true, amountCents: true, method: true, reference: true, receivedAt: true, invoice: { select: { id: true, number: true } } } }),
          stripeConfigured() && client.stripeCustomerId ? listCards(db, id).catch(() => [] as SavedCard[]) : Promise.resolve([] as SavedCard[]),
        ]).then(([invoices, ready, ledger, payments, cards]) => ({ invoices, ready, ledger, payments, cards }))
      : null;
  const hub = hubPath(id, client.hubLinkVersion);

  // To-dos on this client's file. Open ones count on the tab and show on the Overview.
  const [tasks, staff] = await Promise.all([tasksFor(db, id), tab === "tasks" ? staffList(db) : Promise.resolve([])]);
  const openTasks = sortTasks(tasks.open, today);
  const taskCount = countTasks(tasks.open, today);

  const crmWork =
    tab === "work" || tab === "activity"
      ? await Promise.all([
          db.crmRequest.findMany({ where: { customerId: id }, orderBy: { createdAt: "desc" }, take: 40, select: { id: true, number: true, title: true, status: true, createdAt: true, assignedName: true } }),
          db.crmQuote.findMany({ where: { customerId: id }, orderBy: { createdAt: "desc" }, take: 40, select: { id: true, number: true, title: true, status: true, totalCents: true, sentAt: true, createdAt: true } }),
          db.crmJob.findMany({
            where: { customerId: id },
            orderBy: { createdAt: "desc" },
            take: 40,
            select: {
              id: true, number: true, title: true, totalCents: true, status: true, kind: true, repeat: true, intervalDays: true, startDate: true, endDate: true,
              visits: { where: { status: { in: ["scheduled", "on_my_way", "in_progress"] }, date: { not: null } }, orderBy: { date: "asc" }, take: 1, select: { date: true } },
            },
          }),
        ]).then(([requests, quotes, jobs]) => ({ requests, quotes, jobs }))
      : { requests: [], quotes: [], jobs: [] };

  const invoiceRefs = tab === "activity" ? await db.crmInvoice.findMany({ where: { customerId: id }, select: { id: true }, orderBy: { createdAt: "desc" }, take: 80 }) : [];
  const activity =
    tab === "activity"
      ? await activityFor(
          db,
          [
            { entityType: "Customer", entityId: id },
            ...client.properties.map((p) => ({ entityType: "Property", entityId: p.id })),
            ...crmWork.requests.map((r) => ({ entityType: "CrmRequest", entityId: r.id })),
            ...crmWork.quotes.map((q) => ({ entityType: "CrmQuote", entityId: q.id })),
            ...crmWork.jobs.map((j) => ({ entityType: "CrmJob", entityId: j.id })),
            ...invoiceRefs.map((i) => ({ entityType: "CrmInvoice", entityId: i.id })),
          ],
          150
        )
      : [];

  const tabHref = (k: TabKey) => `/admin/crm/clients/${id}${k === "overview" ? "" : `?tab=${k}`}`;

  return (
    <div className="space-y-5">
      <AutoRefresh seconds={20} />
      <Link href="/admin/crm/clients" className="inline-flex items-center gap-1 text-[13px] text-slate-400 hover:text-white">
        <ChevronLeft className="h-4 w-4" /> Clients
      </Link>

      <PageHeader
        title={name}
        meta={
          <>
            <Badge cls={STATUS_BADGE[client.status]}>{STATUS_LABEL[client.status as ClientStatus] ?? client.status}</Badge>
            <Badge>{client.kind === "commercial" ? "Commercial" : "Residential"}</Badge>
            {client.jobberClientId && (
              <Badge cls="border-sky-400/30 bg-sky-400/10 text-sky-200">{locked && <Lock className="h-3 w-3" />}Jobber</Badge>
            )}
            {client.smsConsent === "revoked" && <Badge cls={CONSENT_BADGE.revoked}>Opted out of texts</Badge>}
          </>
        }
        description={
          client.kind === "commercial" && client.companyName && client.firstName !== client.companyName
            ? `Contact: ${[client.firstName, client.lastName].filter(Boolean).join(" ")}`
            : `Client since ${day(client.createdAt)}`
        }
        actions={
          <>
            {client.phone && (
              <a href={`tel:${client.phone}`} className={adminBtn.secondary}>
                <Phone className="h-3.5 w-3.5" /> Call
              </a>
            )}
            {client.phone && client.smsConsent !== "revoked" && (
              <a href={`sms:${client.phone}`} className={adminBtn.secondary}>
                <MessageSquare className="h-3.5 w-3.5" /> Text
              </a>
            )}
            {client.email && (
              <a href={`mailto:${client.email}`} className={adminBtn.secondary}>
                <Mail className="h-3.5 w-3.5" /> Email
              </a>
            )}
            <ActionForm action={openThreadAction} quiet>
              <input type="hidden" name="customerId" value={id} />
              <SubmitButton className={adminBtn.secondary}><MessageSquare className="h-3.5 w-3.5" /> Inbox</SubmitButton>
            </ActionForm>
            <Link href={`/admin/crm/clients/${id}/edit`} className={adminBtn.primary}>
              <Pencil className="h-3.5 w-3.5" /> Edit
            </Link>
          </>
        }
      />

      {client.status !== "archived" && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-white/[0.07] bg-[#0E1322] p-3" aria-label="Add to this client">
          <span className="mr-1 text-[12px] font-medium uppercase tracking-wide text-slate-500">Add</span>
          <Link href={`/admin/crm/jobs/new?client=${client.id}`} className={adminBtn.primary}>
            <Briefcase className="h-3.5 w-3.5" /> New job
          </Link>
          <Link href={`${tabHref("tasks")}#new-task`} className={adminBtn.secondary}>
            <ListTodo className="h-3.5 w-3.5" /> New task
          </Link>
          <ActionForm action={createQuoteAction} quiet>
            <input type="hidden" name="customerId" value={client.id} />
            <SubmitButton className={adminBtn.secondary}><FileText className="h-3.5 w-3.5" /> New quote</SubmitButton>
          </ActionForm>
          <Link href={`/admin/crm/requests/new?client=${client.id}`} className={adminBtn.secondary}>
            <Inbox className="h-3.5 w-3.5" /> New request
          </Link>
        </div>
      )}

      <nav className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1" aria-label="Client sections">
        {TABS.map((t) => (
          <Link key={t.key} href={tabHref(t.key)} scroll={false} className={t.key === tab ? chipOn : chip} aria-current={t.key === tab ? "page" : undefined}>
            {t.label}
            {t.key === "properties" && liveProps.length > 0 && <span className="text-slate-400">{liveProps.length}</span>}
            {t.key === "tasks" && taskCount.open > 0 && (
              <span className={taskCount.overdue > 0 ? "text-rose-300" : "text-slate-400"}>{taskCount.open}</span>
            )}
            {t.key === "notes" && client.crmNotes.length + client.attachments.length > 0 && (
              <span className="text-slate-400">{client.crmNotes.length + client.attachments.length}</span>
            )}
          </Link>
        ))}
      </nav>

      {/* ------------------------------------------------------------ Overview */}
      {tab === "overview" && (
        <div className="grid gap-5 lg:grid-cols-3">
          <div className="min-w-0 space-y-5 lg:col-span-2">
            {client.crmNotes.filter((n) => n.pinned).map((n) => (
              <div key={n.id} className="flex items-start gap-2 rounded-xl border border-amber-400/25 bg-amber-400/[0.07] p-3 text-[13.5px] text-amber-50">
                <Pin className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
                <p className="whitespace-pre-wrap">{n.body}</p>
              </div>
            ))}

            <div className="grid grid-cols-3 gap-3">
              <Stat label="Upcoming visits" value={String(upcoming.length)} sub={upcoming[0]?.date ? `Next ${day(upcoming[0].date)}` : "None scheduled"} />
              <Stat label="Open quotes" value={String(openQuotes.length)} sub={openQuotes.length ? money(openQuotes.reduce((s, q) => s + (q.totalCents ?? 0), 0)) : "None waiting"} />
              <Link href={tabHref("billing")} scroll={false} className="block rounded-xl hover:opacity-90">
                <Stat label="Owing" value={money(owing) || "$0.00"} sub={owing > 0 ? "Unpaid invoices" : credit > 0 ? `${money(credit)} credit on file` : "Nothing outstanding"} warn={owing > 0} />
              </Link>
            </div>

            {offer.length > 0 && client.status !== "archived" && (
              <Panel title="Offer next" subtitle={`Has ${has.length} of ${has.length + offer.length} services. They do not have these yet.`}>
                <ul className="flex flex-wrap gap-2" aria-label="Services this client does not have yet">
                  {offer.map((sv) => (
                    <li key={sv} className="inline-flex h-8 items-center gap-1.5 rounded-full border border-amber-400/30 bg-amber-400/10 px-3 text-[12.5px] font-medium text-amber-100">
                      <Sparkles className="h-3.5 w-3.5 text-amber-300" aria-hidden />
                      {sv}
                    </li>
                  ))}
                </ul>
                <p className="mt-3 text-[12.5px] text-slate-400">Already has: {has.join(", ")}.</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <ActionForm action={createQuoteAction} quiet>
                    <input type="hidden" name="customerId" value={client.id} />
                    <SubmitButton className={adminBtn.primary}>Quote one of these</SubmitButton>
                  </ActionForm>
                </div>
              </Panel>
            )}

            <Panel
              title="Tasks"
              subtitle={taskCount.open === 0 ? undefined : `${taskCount.open} open${taskCount.overdue ? `, ${taskCount.overdue} late` : ""}`}
              action={<Link href={`${tabHref("tasks")}#new-task`} className={btnGhost}>Add task</Link>}
            >
              <TaskList tasks={openTasks.slice(0, 5)} today={today} empty="Nothing to do for this client right now." />
              {openTasks.length > 5 && (
                <Link href={tabHref("tasks")} scroll={false} className={`${btnGhost} mt-2`}>See all {openTasks.length}</Link>
              )}
            </Panel>

            <Panel title="Properties" action={<Link href={tabHref("properties")} className={btnGhost}>Manage</Link>}>
              {liveProps.length === 0 ? (
                <p className="text-[13px] text-slate-500">No property on file yet.</p>
              ) : (
                <ul className="divide-y divide-white/[0.05]">
                  {liveProps.map((p) => (
                    <li key={p.id} className="flex items-start justify-between gap-3 py-2.5 first:pt-0 last:pb-0">
                      <div className="min-w-0">
                        <p className="text-[14px] text-slate-100">
                          {oneLineAddress(p)} {p.label && <span className="text-slate-500">({p.label})</span>}
                        </p>
                        <p className="mt-0.5 flex flex-wrap gap-x-3 text-[12px] text-slate-500">
                          {p.gateCode && <span>Code: {p.gateCode}</span>}
                          {p.petNotes && <span>Pets: {p.petNotes}</span>}
                          {p.lat === null && <span className="text-amber-300">No map pin</span>}
                        </p>
                      </div>
                      <a href={mapsLink(p)} target="_blank" rel="noreferrer" className={btnGhost + " shrink-0"}>
                        <MapPin className="h-3.5 w-3.5" /> Map
                      </a>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>

            <Panel title="Recent work" subtitle={jobberWork.length ? "Includes copies from Jobber not brought over yet" : undefined} action={<Link href={tabHref("work")} className={btnGhost}>See all</Link>}>
              {work.length === 0 ? (
                <p className="text-[13px] text-slate-500">Quotes, jobs, visits and invoices will show here.</p>
              ) : (
                <WorkList rows={work.slice(0, 6)} />
              )}
            </Panel>
          </div>

          <div className="space-y-5">
            <Panel title="Contact">
              <dl className="space-y-2.5 text-[13.5px]">
                <Row k="Phone" v={client.phone ? <a className="text-white hover:text-primary" href={`tel:${client.phone}`}>{client.phone}</a> : null} />
                <Row k="Email" v={client.email ? <a className="break-all text-white hover:text-primary" href={`mailto:${client.email}`}>{client.email}</a> : null} />
                <Row k="Prefers" v={client.contactPref ? (client.contactPref === "sms" ? "Text" : client.contactPref === "email" ? "Email" : "Phone call") : null} />
                <Row k="Billing" v={client.billingStreet ? [client.billingStreet, client.billingCity, client.billingPostalCode].filter(Boolean).join(", ") : "Same as service address"} />
                <Row k="Lead source" v={client.leadSource} />
              </dl>

              {extraMethods.length > 0 && (
                <ul className="mt-3 space-y-1.5 border-t border-white/[0.06] pt-3">
                  {extraMethods.map((m) => (
                    <li key={m.id} className="flex items-center justify-between gap-2 text-[13px]">
                      <span className="min-w-0 truncate text-slate-200">
                        {m.value} {m.label && <span className="text-slate-500">({m.label})</span>}
                      </span>
                      {m.source === "jobber" && locked ? (
                        <Lock className="h-3 w-3 shrink-0 text-slate-600" />
                      ) : (
                        <ActionForm action={removeMethodAction} quiet>
                          <input type="hidden" name="customerId" value={id} />
                          <input type="hidden" name="methodId" value={m.id} />
                          <SubmitButton className={btnGhost}>Remove</SubmitButton>
                        </ActionForm>
                      )}
                    </li>
                  ))}
                </ul>
              )}
              <details className="mt-3 border-t border-white/[0.06] pt-3">
                <summary className="cursor-pointer text-[12.5px] font-medium text-slate-400 hover:text-white">Add another phone or email</summary>
                <ActionForm action={addMethodAction} className="mt-3 space-y-2" resetOnOk>
                  <input type="hidden" name="customerId" value={id} />
                  <div className="grid grid-cols-3 gap-2">
                    <select name="kind" className={input} aria-label="Kind">
                      <option value="phone">Phone</option>
                      <option value="email">Email</option>
                    </select>
                    <input name="value" className={input + " col-span-2"} placeholder="Number or address" aria-label="Number or address" required />
                  </div>
                  <input name="label" className={input} placeholder="Label: work, spouse, billing" aria-label="Label" />
                  <SubmitButton className={adminBtn.secondary}>Add</SubmitButton>
                </ActionForm>
              </details>
            </Panel>

            <Panel title="Other contacts" subtitle="Spouse, tenant, property manager, who pays">
              {client.contacts.length === 0 && <p className="text-[13px] text-slate-500">Just the client so far.</p>}
              <ul className="space-y-3">
                {client.contacts.map((c) => {
                  const phone = c.methods.find((m) => m.kind === "phone")?.value ?? "";
                  const email = c.methods.find((m) => m.kind === "email")?.value ?? "";
                  return (
                    <li key={c.id} className="rounded-lg border border-white/[0.06] p-2.5">
                      <p className="text-[13.5px] font-medium text-slate-100">
                        {[c.firstName, c.lastName].filter(Boolean).join(" ")}
                        {c.role && <span className="font-normal text-slate-500"> · {c.role}</span>}
                        {c.isBilling && <Badge className="ml-2">Billing</Badge>}
                      </p>
                      <p className="mt-0.5 text-[12.5px] text-slate-400">
                        {phone && <a href={`tel:${phone}`} className="hover:text-white">{phone}</a>}
                        {phone && email && "  ·  "}
                        {email && <a href={`mailto:${email}`} className="hover:text-white">{email}</a>}
                      </p>
                      <details className="mt-1.5">
                        <summary className="cursor-pointer text-[12px] text-slate-500 hover:text-white">Edit</summary>
                        <ContactForm customerId={id} contact={{ id: c.id, firstName: c.firstName, lastName: c.lastName ?? "", role: c.role ?? "", isBilling: c.isBilling, phone, email }} />
                        <ActionForm action={deleteContactAction} confirm="Remove this contact?" quiet className="mt-2">
                          <input type="hidden" name="customerId" value={id} />
                          <input type="hidden" name="contactId" value={c.id} />
                          <SubmitButton className={btnGhost}>
                            <Trash2 className="h-3.5 w-3.5" /> Remove contact
                          </SubmitButton>
                        </ActionForm>
                      </details>
                    </li>
                  );
                })}
              </ul>
              <details className="mt-3">
                <summary className="cursor-pointer text-[12.5px] font-medium text-slate-400 hover:text-white">Add a contact</summary>
                <ContactForm customerId={id} />
              </details>
            </Panel>

            <Panel title="Tags">
              {client.tags.length ? (
                <div className="flex flex-wrap gap-1.5">
                  {client.tags.map((t) => (
                    <Link key={t} href={`/admin/crm/clients?tag=${encodeURIComponent(t)}`}>
                      <Badge>{t}</Badge>
                    </Link>
                  ))}
                </div>
              ) : (
                <p className="text-[13px] text-slate-500">No tags. Add them from Edit.</p>
              )}
            </Panel>

            {client.notes && (
              <Panel title="General notes">
                <p className="whitespace-pre-wrap text-[13.5px] text-slate-300">{client.notes}</p>
              </Panel>
            )}

            {owner && (
              <ActionForm action={archiveClientAction} confirm={client.status === "archived" ? "Restore this client?" : "Archive this client? They drop off the main list but nothing is deleted."}>
                <input type="hidden" name="id" value={id} />
                <input type="hidden" name="archived" value={client.status === "archived" ? "false" : "true"} />
                <SubmitButton className={client.status === "archived" ? adminBtn.secondary : btnDanger}>
                  {client.status === "archived" ? "Restore client" : "Archive client"}
                </SubmitButton>
              </ActionForm>
            )}
          </div>
        </div>
      )}

      {/* ---------------------------------------------------------- Properties */}
      {tab === "properties" && (
        <div className="space-y-5">
          {client.properties.map((p) => {
            const propLocked = locked && !!p.jobberPropertyId;
            const photos = client.attachments.filter((a) => a.propertyId === p.id && isImage(a.contentType));
            return (
              <Panel
                key={p.id}
                title={
                  <>
                    {oneLineAddress(p)}
                    {p.label && <span className="font-normal text-slate-500">({p.label})</span>}
                    {p.archivedAt && <Badge>Archived</Badge>}
                  </>
                }
                action={
                  <a href={mapsLink(p)} target="_blank" rel="noreferrer" className={btnGhost}>
                    <MapPin className="h-3.5 w-3.5" /> Open map
                  </a>
                }
              >
                <dl className="grid gap-x-6 gap-y-2.5 text-[13.5px] sm:grid-cols-2">
                  <Row k="Address" v={[p.street2, p.streetAddress, p.city, p.region, p.postalCode].filter(Boolean).join(", ")} />
                  <Row k="Map pin" v={p.lat === null ? <span className="text-amber-300">Not found. Set it by hand below.</span> : p.geocodeSource === "manual" ? "Set by hand" : p.geocodeSource === "jobber" ? "From Jobber" : "Matched from the address"} />
                  <Row k="Gate or door code" v={p.gateCode} />
                  <Row k="Pets" v={p.petNotes ? <span className="inline-flex items-center gap-1"><PawPrint className="h-3.5 w-3.5 text-slate-500" />{p.petNotes}</span> : null} />
                  <div className="sm:col-span-2">
                    <Row k="Access notes" v={p.accessNotes ? <span className="whitespace-pre-wrap">{p.accessNotes}</span> : null} />
                  </div>
                </dl>

                <div className="mt-4 border-t border-white/[0.06] pt-4">
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <p className="text-[12px] font-semibold uppercase tracking-wide text-slate-500">Photos</p>
                    {!p.archivedAt && <FileUploader customerId={id} propertyId={p.id} label="Add photos" imagesOnly />}
                  </div>
                  {photos.length === 0 ? (
                    <p className="text-[13px] text-slate-500">No photos of this property yet.</p>
                  ) : (
                    <ul className="grid grid-cols-3 gap-2 sm:grid-cols-5">
                      {photos.map((a) => (
                        <li key={a.id} className="group relative">
                          <a href={a.url} target="_blank" rel="noreferrer">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src={a.url.replace("/upload/", "/upload/c_fill,w_300,h_300,q_auto,f_auto/")} alt={a.fileName} loading="lazy" className="aspect-square w-full rounded-lg object-cover" />
                          </a>
                          <ActionForm action={deleteAttachmentAction} confirm="Delete this photo?" quiet className="absolute right-1 top-1">
                            <input type="hidden" name="customerId" value={id} />
                            <input type="hidden" name="attachmentId" value={a.id} />
                            <SubmitButton className="rounded bg-black/70 p-1 text-slate-200 hover:text-rose-300">
                              <Trash2 className="h-3.5 w-3.5" />
                              <span className="sr-only">Delete photo</span>
                            </SubmitButton>
                          </ActionForm>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                <details className="mt-4 border-t border-white/[0.06] pt-3">
                  <summary className="cursor-pointer text-[13px] font-medium text-slate-300 hover:text-white">Edit this property</summary>
                  {propLocked && (
                    <p className="mt-3 flex items-start gap-2 text-[12.5px] text-amber-100/90">
                      <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" /> The address comes from Jobber. Codes, pets, access notes and the map pin are yours to edit.
                    </p>
                  )}
                  <ActionForm action={savePropertyAction} className="mt-3">
                    <input type="hidden" name="customerId" value={id} />
                    <input type="hidden" name="propertyId" value={p.id} />
                    <PropertyFields property={p} locked={propLocked} idPrefix={`p-${p.id}`} />
                    <div className="mt-4">
                      <SubmitButton className={adminBtn.primary}>Save property</SubmitButton>
                    </div>
                  </ActionForm>
                  <ActionForm action={archivePropertyAction} confirm={p.archivedAt ? "Restore this property?" : "Archive this property? Nothing is deleted."} quiet className="mt-3">
                    <input type="hidden" name="customerId" value={id} />
                    <input type="hidden" name="propertyId" value={p.id} />
                    <input type="hidden" name="archived" value={p.archivedAt ? "false" : "true"} />
                    <SubmitButton className={btnGhost}>{p.archivedAt ? "Restore property" : "Archive property"}</SubmitButton>
                  </ActionForm>
                </details>
              </Panel>
            );
          })}

          <Panel title="Add a property">
            <ActionForm action={savePropertyAction} resetOnOk>
              <input type="hidden" name="customerId" value={id} />
              <PropertyFields idPrefix="p-new" />
              <div className="mt-4">
                <SubmitButton className={adminBtn.primary}>Add property</SubmitButton>
              </div>
            </ActionForm>
          </Panel>
        </div>
      )}

      {/* ---------------------------------------------------------------- Work */}
      {tab === "work" && (
        <div className="space-y-5">
          <div className="grid grid-cols-3 gap-3">
            <Stat label="Jobs" value={String(byKind("job").length)} sub={`${byKind("job").filter((j) => !/complet|archiv|cancel|closed/.test(j.status ?? "")).length} still running`} />
            <Stat label="Visits done" value={String(visitsDone.length)} sub={visitsDone[0]?.date ? `Last ${day(visitsDone[0].date)}` : "None yet"} />
            <Stat label="Invoiced" value={money(invoiced) || "$0.00"} sub={`${byKind("invoice").length} invoice${byKind("invoice").length === 1 ? "" : "s"}`} />
          </div>

          <Panel title="CRM requests" subtitle={`${crmWork.requests.length} on file`}>
            {crmWork.requests.length === 0 ? (
              <p className="text-[13px] text-slate-500">None.</p>
            ) : (
              <ul className="divide-y divide-white/[0.05]">
                {crmWork.requests.map((r) => (
                  <li key={r.id} className="flex items-start justify-between gap-3 py-2.5 first:pt-0 last:pb-0">
                    <Link href={`/admin/crm/requests/${r.id}`} className="min-w-0 hover:text-white">
                      <p className="truncate text-[13.5px] text-slate-200">#{r.number} {r.title}</p>
                      <p className="text-[12px] text-slate-500">{day(r.createdAt)}{r.assignedName ? ` · ${r.assignedName}` : ""}</p>
                    </Link>
                    <Badge cls={REQUEST_BADGE[r.status]}>{REQUEST_STATUS_LABEL[r.status as RequestStatus] ?? r.status}</Badge>
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          <Panel title="CRM quotes" subtitle={`${crmWork.quotes.length} on file`}>
            {crmWork.quotes.length === 0 ? (
              <p className="text-[13px] text-slate-500">None.</p>
            ) : (
              <ul className="divide-y divide-white/[0.05]">
                {crmWork.quotes.map((q) => (
                  <li key={q.id} className="flex items-start justify-between gap-3 py-2.5 first:pt-0 last:pb-0">
                    <Link href={`/admin/crm/quotes/${q.id}`} className="min-w-0 hover:text-white">
                      <p className="truncate text-[13.5px] text-slate-200">#{q.number} {q.title}</p>
                      <p className="text-[12px] text-slate-500">{money(q.totalCents)} · {day(q.sentAt ?? q.createdAt)}</p>
                    </Link>
                    <Badge cls={QUOTE_BADGE[q.status]}>{QUOTE_STATUS_LABEL[q.status as QuoteStatus] ?? q.status}</Badge>
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          {crmWork.jobs.length > 0 && (
            <Panel title="CRM jobs" subtitle={`${crmWork.jobs.length} on file`}>
              <ul className="divide-y divide-white/[0.05]">
                {crmWork.jobs.map((j) => (
                  <li key={j.id} className="py-2.5 first:pt-0 last:pb-0">
                    <Link href={`/admin/crm/jobs/${j.id}`} className="flex items-center justify-between gap-3 text-[13.5px] text-slate-200 hover:text-white">
                      <span className="min-w-0">
                        <span className="block truncate">#{j.number} {j.title}</span>
                        <span className="block truncate text-[12px] text-slate-500">
                          {j.status === "active" ? `${recurrenceLabel(j)} · ${j.visits[0]?.date ? `next ${dayShort(j.visits[0].date)}` : "no visit booked"}` : JOB_STATUS_LABEL[j.status] ?? j.status}
                        </span>
                      </span>
                      <span className="shrink-0 tabular-nums">{money(j.totalCents)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </Panel>
          )}

          {jobberWork.length > 0 && (
            <p className="rounded-lg border border-sky-400/20 bg-sky-400/[0.06] p-3 text-[12.5px] text-sky-100/90">
              {jobberWork.length} record{jobberWork.length === 1 ? "" : "s"} below {jobberWork.length === 1 ? "is" : "are"} still only a read-only copy from Jobber, marked
              &quot;Jobber copy&quot;. Run Import from Jobber in Settings to bring {jobberWork.length === 1 ? "it" : "them"} over as real records.
            </p>
          )}
          <Panel title="Website leads" subtitle="From the old website form and field leads">
            {client.leads.length === 0 ? (
              <p className="text-[13px] text-slate-500">No requests on file.</p>
            ) : (
              <ul className="divide-y divide-white/[0.05]">
                {client.leads.map((l) => (
                  <li key={l.id} className="flex items-start justify-between gap-3 py-2.5 first:pt-0 last:pb-0">
                    <div className="min-w-0">
                      <p className="truncate text-[13.5px] text-slate-200">{l.message || "Request"}</p>
                      <p className="text-[12px] text-slate-500">{day(l.createdAt)} · {String(l.source).toLowerCase().replace(/_/g, " ")}</p>
                    </div>
                    <Link href="/admin/leads" className="shrink-0"><Badge>{String(l.status).toLowerCase().replace(/_/g, " ")}</Badge></Link>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
          {/* Visits and invoices: everything on file. Quotes and jobs held in the CRM are listed above, so only Jobber's leftover copies show here. */}
          {(["visit", "invoice"] as const).map((k) => (
            <Panel key={k} title={JOBBER_KIND_LABEL[k]} subtitle={`${byKind(k).length} on file`}>
              {byKind(k).length === 0 ? <p className="text-[13px] text-slate-500">None.</p> : <WorkList rows={byKind(k).slice(0, 60)} hideKind />}
            </Panel>
          ))}
          {(["quote", "job"] as const).map((k) => {
            const copies = jobberWork.filter((w) => w.kind === k);
            return copies.length === 0 ? null : (
              <Panel key={k} title={`${JOBBER_KIND_LABEL[k]} still only in Jobber`} subtitle={`${copies.length} not brought over yet`}>
                <WorkList rows={copies.slice(0, 60)} hideKind />
              </Panel>
            );
          })}
        </div>
      )}

      {/* --------------------------------------------------------------- Tasks */}
      {tab === "tasks" && (
        <div className="grid gap-5 lg:grid-cols-3">
          <div className="min-w-0 space-y-5 lg:col-span-2">
            <Panel title="To do" subtitle={taskCount.open === 0 ? "Nothing open" : `${taskCount.open} open${taskCount.overdue ? `, ${taskCount.overdue} late` : ""}`}>
              <TaskList tasks={openTasks} today={today} empty="Nothing to do for this client right now. Add a task and it shows here and on the Tasks list." edit={{ staff, properties: liveProps }} />
            </Panel>
            {tasks.done.length > 0 && (
              <Panel title="Done" subtitle={`Last ${tasks.done.length}`}>
                <TaskList tasks={tasks.done} today={today} empty="" />
              </Panel>
            )}
          </div>
          <div id="new-task" className="scroll-mt-24 space-y-5">
            <Panel title="New task" subtitle="A to-do for the office: a call back, a drop-off, a check. Paid work is a job.">
              {client.status === "archived" ? (
                <p className="text-[13px] text-slate-500">This client is archived. Restore them to add tasks.</p>
              ) : (
                <TaskAddForm customerId={id} staff={staff} properties={liveProps} />
              )}
            </Panel>
            <Link href="/admin/crm/tasks" className={btnGhost}>See tasks for every client</Link>
          </div>
        </div>
      )}

      {/* ------------------------------------------------------------ Messages */}
      {/* ------------------------------------------------------------- Billing */}
      {tab === "billing" && billing && (
        <div className="grid gap-5 lg:grid-cols-3">
          <div className="space-y-5 lg:col-span-2">
            <div className="grid grid-cols-2 gap-3">
              <Stat label="Owing" value={money(crmOwed) || "$0.00"} sub={crmOwed > 0 ? "On invoices sent from here" : "Nothing outstanding"} warn={crmOwed > 0} />
              <Stat label="Credit on file" value={money(credit) || "$0.00"} sub={credit > 0 ? "Use it on the next invoice" : "None"} />
            </div>

            <div className="flex flex-wrap gap-2">
              {billing.ready.length > 0 && (
                <ActionForm action={invoiceVisitsAction} quiet>
                  {billing.ready.map((v) => <input key={v.id} type="hidden" name="visitId" value={v.id} />)}
                  <SubmitButton className={adminBtn.primary}>Invoice {billing.ready.length} finished visit{billing.ready.length === 1 ? "" : "s"} ({money(billing.ready.reduce((a, v) => a + v.subtotalCents, 0))})</SubmitButton>
                </ActionForm>
              )}
              <ActionForm action={createInvoiceAction} quiet>
                <input type="hidden" name="customerId" value={client.id} />
                <SubmitButton className={billing.ready.length ? adminBtn.secondary : adminBtn.primary}>New blank invoice</SubmitButton>
              </ActionForm>
            </div>

            <Panel title="Invoices" subtitle={`${billing.invoices.length} on file`}>
              {billing.invoices.length === 0 ? (
                <p className="text-[13px] text-slate-500">No invoices made here yet.</p>
              ) : (
                <ul className="divide-y divide-white/[0.05]">
                  {billing.invoices.map((i) => {
                    const view = invoiceView(i, today);
                    return (
                      <li key={i.id} className="py-2.5 first:pt-0 last:pb-0">
                        <Link href={`/admin/crm/invoices/${i.id}`} className="flex items-center justify-between gap-3 text-[13.5px] text-slate-200 hover:text-white">
                          <span className="min-w-0">
                            <span className="block truncate">#{i.number} {i.title}</span>
                            <span className="mt-0.5 flex flex-wrap items-center gap-1.5">
                              <Badge cls={INVOICE_BADGE[view]}>{INVOICE_LABEL[view]}</Badge>
                              {i.kind === "deposit" && <Badge cls="border-violet-400/30 bg-violet-400/10 text-violet-200">Deposit</Badge>}
                              {i.dueDate && INVOICE_OPEN.includes(i.status) && <span className="text-[12px] text-slate-500">due {dayShort(i.dueDate)}</span>}
                            </span>
                          </span>
                          <span className="shrink-0 text-right tabular-nums">
                            <span className="block">{money(i.totalCents)}</span>
                            {INVOICE_OPEN.includes(i.status) && i.paidCents > 0 && <span className="block text-[12px] text-slate-500">{money(i.totalCents - i.paidCents)} left</span>}
                          </span>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )}
            </Panel>

            <Panel title="Recent payments">
              {billing.payments.length === 0 ? (
                <p className="text-[13px] text-slate-500">Nothing received yet.</p>
              ) : (
                <ul className="divide-y divide-white/[0.05]">
                  {billing.payments.map((p) => (
                    <li key={p.id} className="flex items-center justify-between gap-3 py-2 text-[13px] first:pt-0 last:pb-0">
                      <span className="min-w-0 text-slate-300">
                        {p.amountCents < 0 ? "Refund" : METHOD_LABEL[p.method] ?? p.method}
                        <span className="text-slate-500"> · {day(p.receivedAt)}{p.invoice ? "" : " · kept as credit"}</span>
                        {p.invoice && <> · <Link href={`/admin/crm/invoices/${p.invoice.id}`} className="text-slate-300 hover:text-white">#{p.invoice.number}</Link></>}
                      </span>
                      <span className={`shrink-0 tabular-nums ${p.amountCents < 0 ? "text-rose-300" : "text-emerald-300"}`}>{money(p.amountCents)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
          </div>

          <div className="space-y-5">
            <Panel title="Client credit" subtitle={credit > 0 ? `${money(credit)} available` : "None on file"}>
              {billing.ledger.length > 0 && (
                <ul className="mb-3 divide-y divide-white/[0.05]">
                  {billing.ledger.map((e) => (
                    <li key={e.id} className="flex items-start justify-between gap-3 py-2 text-[12.5px] first:pt-0">
                      <span className="min-w-0 text-slate-300">{e.reason}<span className="block text-slate-500">{day(e.createdAt)}{e.createdByName ? ` · ${e.createdByName}` : ""}</span></span>
                      <span className={`shrink-0 tabular-nums ${e.amountCents < 0 ? "text-slate-400" : "text-emerald-300"}`}>{e.amountCents > 0 ? "+" : ""}{money(e.amountCents)}</span>
                    </li>
                  ))}
                </ul>
              )}
              <details>
                <summary className="cursor-pointer text-[12.5px] text-slate-400 hover:text-white">Record money received with no invoice</summary>
                <ActionForm action={recordPaymentAction} resetOnOk className="mt-2">
                  <input type="hidden" name="customerId" value={client.id} />
                  <div className="grid grid-cols-2 gap-2">
                    <div><label className={label} htmlFor="cr-amount">Amount</label><input id="cr-amount" name="amount" className={input} inputMode="decimal" /></div>
                    <div>
                      <label className={label} htmlFor="cr-method">How</label>
                      <select id="cr-method" name="method" className={input} defaultValue="etransfer">{PAYMENT_METHODS.filter((m) => m !== "card").map((m) => <option key={m} value={m}>{METHOD_LABEL[m]}</option>)}</select>
                    </div>
                    <div><label className={label} htmlFor="cr-date">Received on</label><input id="cr-date" name="receivedOn" type="date" className={input} defaultValue={today} max={today} /></div>
                    <div><label className={label} htmlFor="cr-ref">Reference</label><input id="cr-ref" name="reference" className={input} maxLength={120} /></div>
                  </div>
                  <SubmitButton className={`${adminBtn.secondary} mt-2`}>Record as credit</SubmitButton>
                  <p className={hint}>Use this for money handed over before there is an invoice. It waits as credit until you use it on one.</p>
                </ActionForm>
              </details>
              {owner && (
                <details className="mt-2">
                  <summary className="cursor-pointer text-[12.5px] text-slate-400 hover:text-white">Add or remove credit (owner)</summary>
                  <ActionForm action={adjustCreditAction} resetOnOk confirm="Change this client's credit?" className="mt-2">
                    <input type="hidden" name="customerId" value={client.id} />
                    <div className="grid grid-cols-2 gap-2">
                      <div><label className={label} htmlFor="adj-amount">Amount</label><input id="adj-amount" name="amount" className={input} inputMode="decimal" /></div>
                      <div>
                        <label className={label} htmlFor="adj-dir">Do what</label>
                        <select id="adj-dir" name="direction" className={input} defaultValue="add"><option value="add">Add credit</option><option value="remove">Remove credit</option></select>
                      </div>
                    </div>
                    <label className={`${label} mt-2`} htmlFor="adj-why">Why (kept on record)</label>
                    <input id="adj-why" name="reason" className={input} maxLength={200} placeholder="Goodwill for a missed visit" />
                    <SubmitButton className={`${adminBtn.secondary} mt-2`}>Save</SubmitButton>
                  </ActionForm>
                </details>
              )}
            </Panel>

            {billing.cards.length > 0 && (
              <Panel title="Cards on file" subtitle="Kept by Stripe at the client's request">
                <ul className="space-y-2">
                  {billing.cards.map((c) => (
                    <li key={c.id}>
                      <ActionForm action={removeCardAction} confirm={`Remove the ${c.brand} ending ${c.last4}?`} className="flex items-center justify-between gap-2">
                        <input type="hidden" name="customerId" value={client.id} /><input type="hidden" name="paymentMethodId" value={c.id} />
                        <span className="text-[13.5px] capitalize text-slate-200">{c.brand} ending {c.last4} <span className="text-slate-500">· {c.exp}</span></span>
                        <SubmitButton className={btnGhost}>Remove</SubmitButton>
                      </ActionForm>
                    </li>
                  ))}
                </ul>
                <p className={hint}>To charge a card, open the invoice.</p>
              </Panel>
            )}

            <Panel title="Client hub link" subtitle="Their own page: visits, quotes, invoices, ask for more work">
              {hub ? (
                <>
                  <CopyLink url={`${siteOrigin()}${hub}`} label="Send this to the client" />
                  <p className={hint}>Anyone with this link can see this client&apos;s visits, quotes and invoices, so send it only to them. It is also what the {"{hub_link}"} field puts in a message.</p>
                  <ActionForm action={cancelHubLinksAction} confirm="Cancel every hub link sent to this client so far? A new link is made." className="mt-2">
                    <input type="hidden" name="customerId" value={client.id} />
                    <SubmitButton className={btnGhost}>Cancel old links and make a new one</SubmitButton>
                  </ActionForm>
                </>
              ) : (
                <p className="text-[13px] text-amber-200">Client links are not set up yet (CRM_LINK_SECRET is missing in Vercel).</p>
              )}
            </Panel>
          </div>
        </div>
      )}

      {tab === "messages" && (
        <div className="grid gap-5 lg:grid-cols-2">
          <Panel title="Text consent" subtitle="Visit, quote and invoice texts go unless they replied STOP. Promotional texts only go to clients marked as agreed.">
            <p className="mb-3 flex flex-wrap items-center gap-2 text-[13.5px] text-slate-300">
              <Badge cls={CONSENT_BADGE[client.smsConsent]}>{SMS_CONSENT_LABEL[client.smsConsent as SmsConsent] ?? client.smsConsent}</Badge>
              {client.smsConsentAt && <span className="text-slate-500">{day(client.smsConsentAt)}</span>}
              {client.smsConsentSource && <span className="text-slate-500">{client.smsConsentSource}</span>}
            </p>
            <ActionForm action={consentAction} className="space-y-3">
              <input type="hidden" name="id" value={id} />
              <div>
                <label className={label} htmlFor="consent">Can we text this client?</label>
                <select id="consent" name="consent" defaultValue={client.smsConsent} className={input}>
                  <option value="granted">Yes, they agreed</option>
                  {/* A STOP cannot be undone by going back to "not asked": service texts go to "not asked". */}
                  {client.smsConsent !== "revoked" && <option value="unknown">Not asked yet — service texts still go</option>}
                  <option value="revoked">No, do not text</option>
                </select>
                {client.smsConsent === "revoked" && (
                  <p className={hint}>
                    Texts start again only if they reply START, or if you pick &quot;Yes, they agreed&quot; and say below how they agreed.
                  </p>
                )}
              </div>
              <div>
                <label className={label} htmlFor="source">How do we know?</label>
                <input id="source" name="source" className={input} placeholder="Verbal, at the door. Or: ticked the box on the quote form." />
                <p className={hint}>Needed when you pick &quot;Yes, they agreed&quot;.</p>
              </div>
              <SubmitButton className={adminBtn.secondary}>Save consent</SubmitButton>
            </ActionForm>
          </Panel>
          <Panel title="Messages">
            <p className="text-[13.5px] text-slate-400">
              Two-way texts and emails with this client will live here once the inbox is switched on (Phase 4). Until then
              the Call, Text and Email buttons at the top open your own phone and mail apps.
            </p>
            <p className="mt-3 text-[13px] text-slate-500">Marketing emails: {client.emailMarketingOk ? "allowed" : "opted out"}</p>
          </Panel>
        </div>
      )}

      {/* --------------------------------------------------------------- Notes */}
      {tab === "notes" && (
        <div className="grid gap-5 lg:grid-cols-3">
          <div className="space-y-5 lg:col-span-2">
            <Panel title="Add a note">
              <ActionForm action={addNoteAction} className="space-y-3" resetOnOk>
                <input type="hidden" name="customerId" value={id} />
                <textarea name="body" rows={3} required className={textarea} placeholder="What should the next person know?" aria-label="Note" />
                <div className="flex flex-wrap items-center gap-3">
                  {liveProps.length > 1 && (
                    <select name="propertyId" className={input + " max-w-[240px]"} aria-label="About which property">
                      <option value="">About the client</option>
                      {liveProps.map((p) => (
                        <option key={p.id} value={p.id}>{p.streetAddress}</option>
                      ))}
                    </select>
                  )}
                  <label className="flex items-center gap-2 text-[13px] text-slate-300">
                    <input type="checkbox" name="pinned" className="h-4 w-4 rounded border-white/20 bg-[#0A0E18]" /> Pin to the top of the client page
                  </label>
                  <SubmitButton className={adminBtn.primary}>Add note</SubmitButton>
                </div>
              </ActionForm>
            </Panel>

            {client.crmNotes.length === 0 ? (
              <p className="text-[13px] text-slate-500">No notes yet.</p>
            ) : (
              <ul className="space-y-3">
                {client.crmNotes.map((n) => (
                  <li key={n.id} className={`rounded-xl border p-3 ${n.pinned ? "border-amber-400/25 bg-amber-400/[0.05]" : "border-white/[0.07] bg-[#0E1322]"}`}>
                    <p className="whitespace-pre-wrap text-[14px] text-slate-100">{n.body}</p>
                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                      <p className="text-[12px] text-slate-500">
                        {n.authorName ?? "Someone"} · {ago(n.createdAt)}
                        {n.property && ` · ${n.property.streetAddress}`}
                      </p>
                      <div className="flex gap-1">
                        <ActionForm action={pinNoteAction} quiet>
                          <input type="hidden" name="customerId" value={id} />
                          <input type="hidden" name="noteId" value={n.id} />
                          <input type="hidden" name="pinned" value={n.pinned ? "false" : "true"} />
                          <SubmitButton className={btnGhost}><Pin className="h-3.5 w-3.5" />{n.pinned ? "Unpin" : "Pin"}</SubmitButton>
                        </ActionForm>
                        <ActionForm action={deleteNoteAction} confirm="Delete this note?" quiet>
                          <input type="hidden" name="customerId" value={id} />
                          <input type="hidden" name="noteId" value={n.id} />
                          <SubmitButton className={btnGhost}><Trash2 className="h-3.5 w-3.5" />Delete</SubmitButton>
                        </ActionForm>
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <Panel title="Files" action={<FileUploader customerId={id} label="Upload" />}>
            {client.attachments.length === 0 ? (
              <p className="text-[13px] text-slate-500">Photos, signed forms, site sketches. Up to 4 MB each.</p>
            ) : (
              <ul className="space-y-2">
                {client.attachments.map((a) => (
                  <li key={a.id} className="flex items-center gap-2.5">
                    <a href={a.url} target="_blank" rel="noreferrer" className="shrink-0">
                      {isImage(a.contentType) ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={a.url.replace("/upload/", "/upload/c_fill,w_96,h_96,q_auto,f_auto/")} alt="" loading="lazy" className="h-11 w-11 rounded-md object-cover" />
                      ) : (
                        <span className="grid h-11 w-11 place-items-center rounded-md bg-white/[0.05] text-slate-400"><FileText className="h-5 w-5" /></span>
                      )}
                    </a>
                    <div className="min-w-0 flex-1">
                      <a href={a.url} target="_blank" rel="noreferrer" className="block truncate text-[13px] text-slate-200 hover:text-white">{a.fileName}</a>
                      <p className="text-[11.5px] text-slate-500">{a.uploadedByName ?? "Someone"} · {ago(a.createdAt)}</p>
                    </div>
                    <ActionForm action={deleteAttachmentAction} confirm="Delete this file?" quiet>
                      <input type="hidden" name="customerId" value={id} />
                      <input type="hidden" name="attachmentId" value={a.id} />
                      <SubmitButton className={btnGhost}><Trash2 className="h-3.5 w-3.5" /><span className="sr-only">Delete</span></SubmitButton>
                    </ActionForm>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>
      )}

      {/* ------------------------------------------------------------ Activity */}
      {tab === "activity" && (
        <Panel title="Activity" subtitle="Who changed what, newest first">
          {activity.length === 0 ? (
            <p className="text-[13px] text-slate-500">Nothing logged yet.</p>
          ) : (
            <ol className="space-y-3">
              {activity.map((a) => (
                <li key={a.id} className="flex gap-3">
                  <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${a.actorKind === "system" ? "bg-sky-400" : a.actorKind === "client" ? "bg-emerald-400" : "bg-primary"}`} />
                  <div className="min-w-0">
                    <p className="text-[13.5px] text-slate-200">{a.summary ?? a.action}</p>
                    <p className="text-[12px] text-slate-500">
                      {a.actorName ?? "System"} · {dayTime(a.createdAt)}
                      {a.entityType === "Property" && " · property"}
                      {a.entityType === "CrmRequest" && " · request"}
                      {a.entityType === "CrmQuote" && " · quote"}
                      {a.entityType === "CrmJob" && " · job"}
                    </p>
                  </div>
                </li>
              ))}
            </ol>
          )}
        </Panel>
      )}
    </div>
  );
}

function Stat({ label, value, sub, warn = false }: { label: string; value: string; sub: string; warn?: boolean }) {
  return (
    <div className="min-w-0 overflow-hidden rounded-xl border border-white/[0.07] bg-[#0E1322] p-3">
      <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">{label}</p>
      <p className={`mt-1 text-[20px] font-semibold tabular-nums ${warn ? "text-amber-300" : "text-white"}`}>{value}</p>
      <p className="mt-0.5 truncate text-[11.5px] text-slate-500">{sub}</p>
    </div>
  );
}

function Row({ k, v }: { k: string; v: React.ReactNode }) {
  return (
    <div className="flex gap-3">
      <dt className="w-24 shrink-0 text-[12px] text-slate-500">{k}</dt>
      <dd className="min-w-0 text-slate-200">{v || <span className="text-slate-600">none</span>}</dd>
    </div>
  );
}

/** A row on the work lists: a CRM record (it has a page to open) or a copy of a Jobber record. */
type ListedWork = WorkSummary & { href?: string; when?: string | null };

function WorkList({ rows, hideKind = false }: { rows: ListedWork[]; hideKind?: boolean }) {
  return (
    <ul className="divide-y divide-white/[0.05]">
      {rows.map((w) => (
        <li key={`${w.kind}-${w.jobberId}`} className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0">
          <div className="min-w-0">
            <p className="truncate text-[13.5px] text-slate-100">
              {!hideKind && <span className="text-slate-500">{JOBBER_KIND_LABEL[w.kind].replace(/s$/, "")} </span>}
              {w.number && <span className="text-slate-400">#{w.number} </span>}
              {w.href ? <Link href={w.href} className="hover:text-primary">{w.title}</Link> : w.title}
            </p>
            <p className="text-[12px] text-slate-500">
              {w.href ? (w.date ? day(w.date) : "No date yet") : w.kind === "visit" ? dayTime(w.date) : day(w.date)}
              {!w.href && <span className="text-slate-600"> · Jobber copy</span>}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {w.totalCents !== null && <span className="text-[13px] tabular-nums text-slate-300">{money(w.totalCents)}</span>}
            {w.status && <Badge>{w.status}</Badge>}
            {w.url && (
              <a href={w.url} target="_blank" rel="noreferrer" aria-label="Open in Jobber" className="text-slate-500 hover:text-white">
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}

function ContactForm({
  customerId,
  contact,
}: {
  customerId: string;
  contact?: { id: string; firstName: string; lastName: string; role: string; isBilling: boolean; phone: string; email: string };
}) {
  return (
    <ActionForm action={saveContactAction} className="mt-3 space-y-2" resetOnOk={!contact}>
      <input type="hidden" name="customerId" value={customerId} />
      {contact && <input type="hidden" name="contactId" value={contact.id} />}
      <div className="grid grid-cols-2 gap-2">
        <input name="firstName" defaultValue={contact?.firstName} className={input} placeholder="First name" aria-label="First name" required />
        <input name="lastName" defaultValue={contact?.lastName} className={input} placeholder="Last name" aria-label="Last name" />
      </div>
      <input name="role" defaultValue={contact?.role} className={input} placeholder="Role: spouse, tenant, property manager" aria-label="Role" />
      <div className="grid grid-cols-2 gap-2">
        <input name="phone" type="tel" defaultValue={contact?.phone} className={input} placeholder="Phone" aria-label="Phone" />
        <input name="email" type="email" defaultValue={contact?.email} className={input} placeholder="Email" aria-label="Email" />
      </div>
      <label className="flex items-center gap-2 text-[13px] text-slate-300">
        <input type="checkbox" name="isBilling" defaultChecked={contact?.isBilling} className="h-4 w-4 rounded border-white/20 bg-[#0A0E18]" /> Sends the payments
      </label>
      <SubmitButton className={adminBtn.secondary}>{contact ? "Save contact" : "Add contact"}</SubmitButton>
    </ActionForm>
  );
}
