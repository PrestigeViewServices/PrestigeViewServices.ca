import Link from "next/link";
import { notFound } from "next/navigation";
import { Briefcase, ExternalLink, Eye, EyeOff, MessageSquareWarning, Send } from "lucide-react";
import { getDb } from "@/lib/db";
import { NotConfigured } from "@/components/admin/not-configured";
import { AutoRefresh } from "@/components/admin/game-plan/auto-refresh";
import { Badge, PageHeader, Panel, adminBtn } from "@/components/admin/page-header";
import { ActionForm, SubmitButton } from "@/components/admin/crm/action-form";
import { ActivityList } from "@/components/admin/crm/activity-list";
import { CopyLink } from "@/components/admin/crm/copy-link";
import { FileUploader } from "@/components/admin/crm/file-uploader";
import { QuoteBuilder } from "@/components/admin/crm/quote-builder";
import { btnGhost, hint, input } from "@/components/admin/crm/styles";
import {
  approveQuoteByStaffAction,
  archiveQuoteAction,
  cancelQuoteLinksAction,
  convertQuoteAction,
  reviseQuoteAction,
  sendQuoteAction,
  setQuotePhotoVisibleAction,
} from "@/app/admin/crm/quote-actions";
import { deleteAttachmentAction } from "@/app/admin/crm/actions";
import { getCrmActor, requireCrm } from "@/lib/crm/access";
import { activityFor } from "@/lib/crm/activity";
import { clientName } from "@/lib/crm/client-shared";
import { day, dayTime, money, oneLineAddress } from "@/lib/crm/format";
import { linksConfigured } from "@/lib/crm/links";
import { messagingMode } from "@/lib/crm/messaging";
import { isIncluded, lineTotalCents, packagesIn, quoteTotals, type MathLine } from "@/lib/crm/quote-math";
import { PACKAGE_LABEL, QUOTE_BADGE, QUOTE_EDITABLE, QUOTE_OPEN, QUOTE_STATUS_LABEL, isExpired, type QuoteStatus } from "@/lib/crm/quote-shared";
import { followUpSettings, quoteLink } from "@/lib/crm/quotes";
import { moduleSource } from "@/lib/crm/settings";
import { canText as textAllowed } from "@/lib/crm/text-consent";

export const dynamic = "force-dynamic";
export const metadata = { title: "Quote" };

const OUTBOX_LABEL: Record<string, string> = { queued: "Waiting to send", sending: "Sending", sent: "Sent to the client", test: "Test only", skipped: "Not sent", failed: "Failed" };
const OUTBOX_BADGE: Record<string, string> = {
  sent: "border-emerald-400/30 bg-emerald-400/10 text-emerald-200",
  test: "border-amber-400/30 bg-amber-400/10 text-amber-200",
  failed: "border-rose-400/30 bg-rose-400/10 text-rose-200",
  skipped: "border-rose-400/30 bg-rose-400/10 text-rose-200",
};

export default async function QuotePage({ params }: { params: Promise<{ id: string }> }) {
  await requireCrm();
  const db = getDb();
  if (!db) return <NotConfigured service="Database" reason="The CRM needs the database." envVars={["DATABASE_URL"]} />;
  const { id } = await params;
  const q = await db.crmQuote.findUnique({
    where: { id },
    include: {
      customer: {
        select: {
          id: true, firstName: true, lastName: true, companyName: true, kind: true, phone: true, email: true, smsConsent: true,
          properties: { where: { archivedAt: null }, orderBy: { createdAt: "asc" }, select: { id: true, streetAddress: true, street2: true, city: true } },
        },
      },
      property: { select: { streetAddress: true, street2: true, city: true } },
      request: { select: { id: true, number: true, title: true } },
      lines: { orderBy: { sort: "asc" } },
      attachments: { orderBy: { createdAt: "desc" } },
      job: { select: { id: true, number: true } },
    },
  });
  if (!q) notFound();

  const [actor, catalog, activity, messages, mode, quotesSource, followUps] = await Promise.all([
    getCrmActor(),
    db.crmCatalogItem.findMany({ where: { active: true }, orderBy: [{ category: "asc" }, { sort: "asc" }, { name: "asc" }], select: { id: true, name: true, description: true, category: true, unitPriceCents: true, unitCostCents: true, unit: true, taxable: true } }),
    activityFor(db, [{ entityType: "CrmQuote", entityId: id }], 80),
    db.crmOutbox.findMany({ where: { entityType: "CrmQuote", entityId: id }, orderBy: { createdAt: "desc" }, take: 20 }),
    messagingMode(db),
    moduleSource(db, "quotes"),
    followUpSettings(db),
  ]);
  const owner = actor?.kind === "owner";
  const status = q.status as QuoteStatus;
  const editable = QUOTE_EDITABLE.includes(status);
  const open = QUOTE_OPEN.includes(status);
  const link = quoteLink(q);
  const expired = isExpired(q.validUntil);
  const reallyLive = mode === "live" && quotesSource === "crm";
  // A quote the client asked for is a service text: it goes unless they replied STOP.
  const canText = textAllowed(q.customer, "service").ok;
  const packages = packagesIn(q.lines as MathLine[]);
  const totals = quoteTotals(q.lines as MathLine[], q);

  const side = (
    <>

      {status === "approved" && (
        <Panel title="Approved. Turn it into a job.">
          <ActionForm action={convertQuoteAction} quiet>
            <input type="hidden" name="id" value={q.id} />
            <SubmitButton className={adminBtn.primary + " w-full justify-center"}>
              <Briefcase className="h-3.5 w-3.5" /> Convert to job
            </SubmitButton>
          </ActionForm>
          <p className={hint}>Creates the job with the lines the client chose. Scheduling arrives with the Jobs phase.</p>
        </Panel>
      )}

      {q.job && (
        <Panel title="Job">
          <Link href={`/admin/crm/jobs/${q.job.id}`} className={adminBtn.secondary}>
            <Briefcase className="h-3.5 w-3.5" /> Open job #{q.job.number}
          </Link>
        </Panel>
      )}

      {editable && (
        <Panel title={q.sentAt ? "Send again" : "Send to the client"}>
          {!linksConfigured() ? (
            <p className="text-[13px] text-amber-200">
              Client links are not set up yet. An owner needs to add <code className="text-amber-100">CRM_LINK_SECRET</code> in Vercel. See CRM Settings.
            </p>
          ) : (
            <ActionForm action={sendQuoteAction}>
              <input type="hidden" name="id" value={q.id} />
              <div className="space-y-1">
                <label className="flex min-h-9 items-start gap-2 py-1 text-[13.5px] text-slate-200">
                  <input type="checkbox" name="email" defaultChecked={!!q.customer.email} disabled={!q.customer.email} className="mt-0.5 h-4 w-4 accent-blue-500" />
                  <span className="min-w-0">
                    Email
                    <span className="block truncate text-[12px] text-slate-500">{q.customer.email ?? "No email on file"}</span>
                  </span>
                </label>
                <label className="flex min-h-9 items-start gap-2 py-1 text-[13.5px] text-slate-200">
                  <input type="checkbox" name="sms" defaultChecked={canText} disabled={!canText} className="mt-0.5 h-4 w-4 accent-blue-500" />
                  <span className="min-w-0">
                    Text
                    <span className="block text-[12px] text-slate-500">
                      {!q.customer.phone ? "No phone on file" : q.customer.smsConsent === "revoked" ? "They replied STOP to texts" : q.customer.phone}
                    </span>
                  </span>
                </label>
              </div>
              <p className={`mt-2 rounded-md border p-2 text-[12px] ${reallyLive ? "border-emerald-400/20 bg-emerald-400/[0.06] text-emerald-100" : "border-amber-400/20 bg-amber-400/[0.06] text-amber-100"}`}>
                {reallyLive
                  ? "Live: the client receives this."
                  : mode === "live"
                    ? "Quotes are still run from Jobber, so this stays a test. The client receives nothing; a copy goes to the owner."
                    : "Test mode: the client receives nothing. A copy goes to the owner so you can see exactly what they would get."}
              </p>
              {expired && <p className="mt-2 text-[12.5px] text-rose-300">The good-until date has passed. Move it forward and save first.</p>}
              <SubmitButton className={adminBtn.primary + " mt-3"}>
                <Send className="h-3.5 w-3.5" /> {q.sentAt ? "Send again" : "Send quote"}
              </SubmitButton>
              <p className={hint}>Untick both to mark it sent and share the link yourself.</p>
            </ActionForm>
          )}
        </Panel>
      )}

      {link && status !== "draft" && status !== "archived" && (
        <Panel title="Client link">
          <CopyLink url={link} label="Anyone with this link can view and approve the quote" />
          <div className="mt-2 flex flex-wrap gap-1">
            <a href={link} target="_blank" rel="noreferrer" className={btnGhost + " -ml-2"}>
              <ExternalLink className="h-3.5 w-3.5" /> See what the client sees
            </a>
            <ActionForm action={cancelQuoteLinksAction} confirm="Cancel every link sent for this quote? The client will need a new one." quiet>
              <input type="hidden" name="id" value={q.id} />
              <SubmitButton className={btnGhost}>Cancel links</SubmitButton>
            </ActionForm>
          </div>
          {open && <p className={hint}>Opening it while signed in here does not count as the client viewing it.</p>}
        </Panel>
      )}

      {editable && (
        <Panel title="They said yes another way">
          <ActionForm action={approveQuoteByStaffAction} confirm="Mark this quote approved without a signature?">
            <input type="hidden" name="id" value={q.id} />
            <input name="clientSaid" maxLength={80} placeholder="Who said yes, and how (e.g. Jane, by phone)" aria-label="Who approved and how" className={input} />
            <SubmitButton className={adminBtn.secondary + " mt-2"}>Mark approved</SubmitButton>
            <p className={hint}>Logged under your name with no signature. Prefer the link when you can: a signed approval ends arguments.</p>
          </ActionForm>
        </Panel>
      )}

      {(status === "approved" || status === "converted") && (
        <Panel title="Approval">
          <dl className="space-y-1.5 text-[13px]">
            <Row k="By" v={q.approvedName ?? "unknown"} />
            <Row k="When" v={dayTime(q.approvedAt)} />
            <Row k="How" v={q.approvedVia ?? "unknown"} />
            {q.selectedPackage && <Row k="Package" v={PACKAGE_LABEL[q.selectedPackage as keyof typeof PACKAGE_LABEL] ?? q.selectedPackage} />}
          </dl>
          {q.signatureData ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={q.signatureData} alt={`Signature of ${q.approvedName ?? "the client"}`} className="mt-3 h-24 w-full rounded-md border border-white/10 bg-white object-contain" />
          ) : (
            <p className="mt-2 text-[12.5px] text-amber-200">No signature on file.</p>
          )}
        </Panel>
      )}

      <Panel title="Messages for this quote" action={owner ? <Link href="/admin/crm/outbox" className="text-[12px] text-slate-400 hover:text-white">Outbox</Link> : undefined}>
        {messages.length === 0 ? (
          <p className="text-[13px] text-slate-500">Nothing sent yet.</p>
        ) : (
          <ul className="space-y-2.5">
            {messages.map((m) => (
              <li key={m.id} className="text-[13px]">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-slate-200">{m.kind === "quote_followup" ? "Follow-up" : "Quote"} by {m.channel === "sms" ? "text" : "email"}</span>
                  <Badge cls={OUTBOX_BADGE[m.status]}>{OUTBOX_LABEL[m.status] ?? m.status}</Badge>
                </div>
                <p className="text-[12px] text-slate-500">{dayTime(m.sentAt ?? m.createdAt)}{m.detail ? ` · ${m.detail}` : ""}</p>
              </li>
            ))}
          </ul>
        )}
        {(status === "sent" || status === "viewed") && (
          <p className="mt-3 border-t border-white/[0.06] pt-3 text-[12px] text-slate-500">
            {!followUps.on
              ? "Automatic follow-ups are off (CRM Settings)."
              : !q.followUpsOn
                ? "Automatic follow-ups are off for this quote."
                : q.followUpCount >= followUps.days.length
                  ? `All ${followUps.days.length} follow-ups have gone. Time for a phone call.`
                  : `Follow-up ${q.followUpCount + 1} of ${followUps.days.length} goes on day ${followUps.days[q.followUpCount]} after sending.`}
          </p>
        )}
      </Panel>

      <Panel title="Photos" subtitle="Staff only unless you share one">
        <FileUploader customerId={q.customer.id} quoteId={q.id} label="Add photos" />
        {q.attachments.length > 0 && (
          <ul className="mt-3 grid grid-cols-2 gap-2">
            {q.attachments.map((a) => {
              const image = (a.contentType ?? "").startsWith("image/");
              return (
                <li key={a.id} className="overflow-hidden rounded-md border border-white/[0.08] bg-black/20">
                  <a href={a.url} target="_blank" rel="noreferrer" className="block">
                    {image ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={a.url} alt={a.fileName} loading="lazy" className="aspect-square w-full object-cover" />
                    ) : (
                      <span className="flex aspect-square items-center justify-center p-2 text-center text-[12px] text-slate-400">{a.fileName}</span>
                    )}
                  </a>
                  <div className="flex items-center justify-between gap-1 px-1.5 py-1">
                    {image ? (
                      <ActionForm action={setQuotePhotoVisibleAction} quiet>
                        <input type="hidden" name="quoteId" value={q.id} />
                        <input type="hidden" name="attachmentId" value={a.id} />
                        <input type="hidden" name="visible" value={a.clientVisible ? "false" : "true"} />
                        <SubmitButton className={`inline-flex h-7 items-center gap-1 rounded-sm px-1.5 text-[11.5px] font-medium ${a.clientVisible ? "text-emerald-300" : "text-slate-500 hover:text-white"}`}>
                          {a.clientVisible ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
                          {a.clientVisible ? "Client sees it" : "Staff only"}
                        </SubmitButton>
                      </ActionForm>
                    ) : (
                      <span className="px-1.5 text-[11.5px] text-slate-600">Staff only</span>
                    )}
                    <ActionForm action={deleteAttachmentAction} confirm={`Delete ${a.fileName}?`} quiet>
                      <input type="hidden" name="customerId" value={q.customer.id} />
                      <input type="hidden" name="attachmentId" value={a.id} />
                      <SubmitButton className="inline-flex h-7 items-center rounded-sm px-1.5 text-[11.5px] text-slate-500 hover:text-rose-300">Delete</SubmitButton>
                    </ActionForm>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Panel>

      {status !== "converted" && (
        <div className="flex flex-wrap gap-1">
          {(status === "approved" || status === "sent" || status === "viewed" || status === "changes_requested") && (
            <ActionForm action={reviseQuoteAction} confirm={status === "approved" ? "Reopen this approved quote? The approval and signature are cleared and the old link stops working." : "Pull this quote back to a draft? The link already sent stops working."} quiet>
              <input type="hidden" name="id" value={q.id} />
              <SubmitButton className={btnGhost}>{status === "approved" ? "Revise (clears the approval)" : "Pull back to draft"}</SubmitButton>
            </ActionForm>
          )}
          <ActionForm action={archiveQuoteAction} confirm={status === "archived" ? undefined : "Archive this quote? Use this when the client said no."} quiet>
            <input type="hidden" name="id" value={q.id} />
            <input type="hidden" name="archived" value={status === "archived" ? "false" : "true"} />
            <SubmitButton className={btnGhost}>{status === "archived" ? "Restore as a draft" : "Archive (lost)"}</SubmitButton>
          </ActionForm>
        </div>
      )}

      <Panel title="Activity" subtitle="Who did what, newest first">
        <ActivityList rows={activity} />
      </Panel>
    </>
  );

  return (
    <div className="space-y-5">
      <AutoRefresh seconds={30} />
      <PageHeader
        title={`Quote #${q.number}`}
        meta={
          <>
            <Badge cls={QUOTE_BADGE[q.status]}>{QUOTE_STATUS_LABEL[status] ?? q.status}</Badge>
            {open && expired && <Badge cls="border-rose-400/30 bg-rose-400/10 text-rose-200">Expired</Badge>}
          </>
        }
        description={
          <>
            <Link href={`/admin/crm/clients/${q.customer.id}`} className="text-slate-200 hover:text-white">{clientName(q.customer)}</Link>
            {q.request && (
              <>
                {" · from "}
                <Link href={`/admin/crm/requests/${q.request.id}`} className="text-slate-300 hover:text-white">request #{q.request.number}</Link>
              </>
            )}
            {q.sentAt && ` · sent ${dayTime(q.sentAt)}`}
            {q.viewedAt && ` · opened ${dayTime(q.viewedAt)}`}
          </>
        }
        actions={<Link href="/admin/crm/quotes" className={adminBtn.secondary}>All quotes</Link>}
      />

      {/* First on the page: on a phone the side panel sits under the whole builder. */}
      {status === "changes_requested" && q.changeRequest && (
        <section className="rounded-xl border border-amber-400/30 bg-amber-400/[0.07] p-4">
          <h2 className="flex items-center gap-2 text-[13px] font-semibold text-amber-100">
            <MessageSquareWarning className="h-4 w-4" /> The client asked for changes
          </h2>
          <p className="mt-2 whitespace-pre-wrap break-words text-[13.5px] text-amber-50">{q.changeRequest}</p>
          <p className="mt-2 text-[12px] text-amber-200/70">{dayTime(q.changesRequestedAt)}. Edit the quote, save, then send it again.</p>
        </section>
      )}

      {editable ? (
        <QuoteBuilder
          quoteId={q.id}
          initial={{
            title: q.title,
            propertyId: q.propertyId,
            message: q.message,
            internalNotes: q.internalNotes,
            terms: q.terms,
            discountKind: q.discountKind,
            discountValue: q.discountValue,
            depositKind: q.depositKind,
            depositValue: q.depositValue,
            selectedPackage: q.selectedPackage,
            validUntil: q.validUntil,
            followUpsOn: q.followUpsOn,
            lines: q.lines.map((l) => ({
              catalogItemId: l.catalogItemId, name: l.name, description: l.description, qtyHundredths: l.qtyHundredths, unitPriceCents: l.unitPriceCents,
              unitCostCents: l.unitCostCents, taxable: l.taxable, kind: l.kind, packageKey: l.packageKey, selected: l.selected,
            })),
          }}
          properties={q.customer.properties}
          catalog={catalog}
          showCost={owner}
          side={side}
        />
      ) : (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
          <div className="min-w-0 space-y-5">
            <Panel title={q.title} subtitle={[q.property ? oneLineAddress(q.property) : null, q.validUntil ? `good until ${day(`${q.validUntil}T12:00:00Z`)}` : null].filter(Boolean).join(" · ") || undefined} bodyClassName="p-0">
              <ul className="divide-y divide-white/[0.05]">
                {q.lines.map((l) => {
                  const inc = isIncluded(l as MathLine, q.selectedPackage);
                  return (
                    <li key={l.id} className={`flex items-start justify-between gap-3 px-4 py-3 ${inc ? "" : "opacity-45"}`}>
                      <div className="min-w-0">
                        <p className="text-[14px] font-medium text-white">
                          {l.name}
                          {l.kind === "optional" && <span className="ml-2 text-[11.5px] font-normal text-slate-500">{inc ? "add-on, chosen" : "add-on, not chosen"}</span>}
                          {l.kind === "package" && <span className="ml-2 text-[11.5px] font-normal text-slate-500">{PACKAGE_LABEL[l.packageKey as keyof typeof PACKAGE_LABEL] ?? ""} package{inc ? "" : ", not chosen"}</span>}
                        </p>
                        {l.description && <p className="whitespace-pre-wrap text-[12.5px] text-slate-400">{l.description}</p>}
                        <p className="text-[12px] text-slate-500">{l.qtyHundredths / 100} × {money(l.unitPriceCents)}{l.taxable ? "" : " · no HST"}</p>
                      </div>
                      <p className="shrink-0 text-[14px] font-semibold tabular-nums text-white">{money(lineTotalCents(l))}</p>
                    </li>
                  );
                })}
              </ul>
              <dl className="space-y-1 border-t border-white/[0.08] px-4 py-3 text-[14px]">
                <Row k="Subtotal" v={money(totals.subtotalCents)} wide />
                {totals.discountCents > 0 && <Row k="Discount" v={`- ${money(totals.discountCents)}`} wide />}
                <Row k="HST 13%" v={money(totals.taxCents)} wide />
                <div className="flex items-baseline justify-between border-t border-white/[0.08] pt-2">
                  <dt className="font-semibold text-white">Total</dt>
                  <dd className="text-[22px] font-semibold tabular-nums text-white">{money(totals.totalCents)}</dd>
                </div>
                {totals.depositCents > 0 && <Row k="Deposit" v={money(totals.depositCents)} wide />}
                {owner && totals.costCents > 0 && <Row k="Gross profit" v={`${money(totals.marginCents)} (${Math.round((totals.marginCents / Math.max(1, totals.subtotalCents - totals.discountCents)) * 100)}%)`} wide />}
              </dl>
            </Panel>
            {packages.length > 0 && !q.selectedPackage && <p className="text-[12.5px] text-amber-200">No package was picked on this quote.</p>}
            {(q.message || q.terms || q.internalNotes) && (
              <Panel title="Notes">
                <div className="space-y-3 text-[13.5px]">
                  {q.message && <Block k="Message to the client" v={q.message} />}
                  {q.terms && <Block k="Terms" v={q.terms} />}
                  {q.internalNotes && <Block k="Internal notes (never shown to the client)" v={q.internalNotes} />}
                </div>
              </Panel>
            )}
          </div>
          <div className="min-w-0 space-y-5">{side}</div>
        </div>
      )}
    </div>
  );
}

function Row({ k, v, wide = false }: { k: string; v: React.ReactNode; wide?: boolean }) {
  return (
    <div className={wide ? "flex justify-between" : "flex gap-3"}>
      <dt className={wide ? "text-slate-400" : "w-16 shrink-0 text-[12px] text-slate-500"}>{k}</dt>
      <dd className={wide ? "tabular-nums text-slate-100" : "min-w-0 break-words text-slate-200"}>{v}</dd>
    </div>
  );
}

function Block({ k, v }: { k: string; v: string }) {
  return (
    <div>
      <p className="text-[12px] font-medium text-slate-500">{k}</p>
      <p className="mt-0.5 whitespace-pre-wrap break-words text-slate-200">{v}</p>
    </div>
  );
}
