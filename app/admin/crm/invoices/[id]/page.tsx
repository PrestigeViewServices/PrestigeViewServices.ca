import Link from "next/link";
import { notFound } from "next/navigation";
import { CreditCard, Send } from "lucide-react";
import { getDb } from "@/lib/db";
import { NotConfigured } from "@/components/admin/not-configured";
import { AutoRefresh } from "@/components/admin/game-plan/auto-refresh";
import { Badge, PageHeader, Panel, adminBtn } from "@/components/admin/page-header";
import { ActionForm, SubmitButton } from "@/components/admin/crm/action-form";
import { ActivityList } from "@/components/admin/crm/activity-list";
import { CopyLink } from "@/components/admin/crm/copy-link";
import { InvoiceEditor } from "@/components/admin/crm/invoice-editor";
import { btnDanger, btnGhost, hint, input, label } from "@/components/admin/crm/styles";
import { getCrmActor, requireCrm } from "@/lib/crm/access";
import { activityFor } from "@/lib/crm/activity";
import { clientName } from "@/lib/crm/client-shared";
import { day, dayTime, money } from "@/lib/crm/format";
import { INVOICE_BADGE, INVOICE_LABEL, INVOICE_OPEN, METHOD_LABEL, PAYMENT_METHODS, invoiceView } from "@/lib/crm/invoice-shared";
import { creditBalance } from "@/lib/crm/invoices";
import { invoicePath, siteOrigin } from "@/lib/crm/links";
import { messagingMode } from "@/lib/crm/messaging";
import { qboStatus } from "@/lib/crm/qbo";
import { centsToInput, qtyToInput } from "@/lib/crm/quote-math";
import { torontoDay } from "@/lib/crm/quote-shared";
import { dayLong } from "@/lib/crm/schedule-shared";
import { moduleSource } from "@/lib/crm/settings";
import { listCards, stripeConfigured, type SavedCard } from "@/lib/crm/stripe";
import { canText as textAllowed } from "@/lib/crm/text-consent";
import {
  applyCreditAction, chargeCardAction, deleteDraftAction, markSentAction, recordPaymentAction, refundAction, sendInvoiceAction, voidInvoiceAction,
} from "../../invoice-actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Invoice" };

export default async function InvoicePage({ params }: { params: Promise<{ id: string }> }) {
  await requireCrm();
  const db = getDb();
  if (!db) return <NotConfigured service="Database" reason="The CRM needs the database." envVars={["DATABASE_URL"]} />;
  const { id } = await params;
  const inv = await db.crmInvoice.findUnique({
    where: { id },
    include: {
      customer: { select: { id: true, firstName: true, lastName: true, companyName: true, kind: true, email: true, phone: true, smsConsent: true, stripeCustomerId: true } },
      job: { select: { id: true, number: true, title: true } },
      lines: { orderBy: { sort: "asc" } },
      payments: { orderBy: { receivedAt: "desc" } },
      visits: { orderBy: { date: "asc" }, select: { id: true, date: true } },
      installment: { select: { label: true } },
    },
  });
  if (!inv) notFound();
  const invoicesOnJobber = !!inv.jobberInvoiceId && (await moduleSource(db, "invoices")) !== "crm";
  const today = torontoDay();
  const open = INVOICE_OPEN.includes(inv.status);
  const draft = inv.status === "draft";
  const [actor, activity, credit, catalog, mode, source, qbo, cards] = await Promise.all([
    getCrmActor(),
    activityFor(db, [{ entityType: "CrmInvoice", entityId: id }], 40),
    creditBalance(db, inv.customerId),
    draft ? db.crmCatalogItem.findMany({ where: { active: true }, orderBy: [{ category: "asc" }, { sort: "asc" }, { name: "asc" }], select: { id: true, name: true, description: true, category: true, unitPriceCents: true, unitCostCents: true, taxable: true } }) : Promise.resolve([]),
    messagingMode(db),
    moduleSource(db, "invoices"),
    qboStatus(db),
    open && stripeConfigured() && inv.customer.stripeCustomerId ? listCards(db, inv.customerId).catch(() => [] as SavedCard[]) : Promise.resolve([] as SavedCard[]),
  ]);
  const owner = actor?.kind === "owner";
  const view = invoiceView(inv, today);
  const owed = open ? Math.max(0, inv.totalCents - inv.paidCents) : 0;
  const path = invoicePath(inv.id, inv.linkVersion);
  const live = mode === "live" && source === "crm";
  // An invoice is a service text: it goes unless the client replied STOP.
  const canText = textAllowed(inv.customer, "service").ok;
  const refundedOf = (pid: string) => -inv.payments.filter((p) => p.refundOfId === pid).reduce((a, p) => a + p.amountCents, 0);

  return (
    <div className="space-y-5">
      <AutoRefresh seconds={30} />
      <PageHeader
        title={`Invoice #${inv.number}`}
        meta={
          <>
            <Badge cls={INVOICE_BADGE[view]}>{INVOICE_LABEL[view]}</Badge>
            {inv.kind === "deposit" && <Badge cls="border-violet-400/30 bg-violet-400/10 text-violet-200">Deposit</Badge>}
            {inv.viewedAt && <Badge cls="border-white/10 bg-white/[0.04] text-slate-300">Opened by client</Badge>}
          </>
        }
        description={
          <>
            <Link href={`/admin/crm/clients/${inv.customer.id}`} className="text-slate-200 hover:text-white">{clientName(inv.customer)}</Link>
            {` · ${inv.title}`}
          </>
        }
        actions={
          <>
            {inv.job && <Link href={`/admin/crm/jobs/${inv.job.id}`} className={adminBtn.secondary}>Job #{inv.job.number}</Link>}
            <Link href="/admin/crm/invoices" className={adminBtn.secondary}>All invoices</Link>
          </>
        }
      />

      {inv.jobberInvoiceId && (
        <p className="rounded-lg border border-sky-400/20 bg-sky-400/[0.06] p-3 text-[13px] text-slate-300">
          Brought over from Jobber. It is never chased automatically and never copied to QuickBooks. What was paid on it is
          the total Jobber recorded{invoicesOnJobber ? ", and it is refreshed from Jobber each day while Invoices is still run from Jobber" : ""}.
        </p>
      )}

      {inv.status === "void" && (
        <p className="rounded-lg border border-white/10 bg-white/[0.03] p-3 text-[13px] text-slate-300">
          Voided {day(inv.voidedAt)}{inv.voidReason ? `: ${inv.voidReason}` : ""}. The client&apos;s link no longer works, and the work on it can be invoiced again.
        </p>
      )}

      <div className="grid gap-5 xl:grid-cols-[1fr_340px]">
        <div className="space-y-5">
          {draft ? (
            <Panel title="Draft" subtitle="Not sent yet. Edit freely.">
              <InvoiceEditor
                invoiceId={inv.id}
                deposit={inv.kind === "deposit"}
                catalog={catalog}
                initial={{ title: inv.title, issueDate: inv.issueDate ?? today, dueDate: inv.dueDate ?? today, message: inv.message ?? "", terms: inv.terms ?? "", lines: inv.lines.map((l) => ({ name: l.name, description: l.description, qtyHundredths: l.qtyHundredths, unitPriceCents: l.unitPriceCents, taxable: l.taxable })) }}
              />
            </Panel>
          ) : (
            <Panel title={inv.title} subtitle={`${inv.issueDate ? `Dated ${dayLong(inv.issueDate)}` : ""}${inv.dueDate ? ` · due ${dayLong(inv.dueDate)}` : ""}`} bodyClassName="p-0">
              <ul className="divide-y divide-white/[0.05]">
                {inv.lines.map((l) => (
                  <li key={l.id} className="flex items-start justify-between gap-3 px-4 py-3">
                    <div className="min-w-0">
                      <p className="text-[14px] font-medium text-white">{l.name}</p>
                      {l.description && <p className="mt-0.5 whitespace-pre-wrap text-[12.5px] text-slate-400">{l.description}</p>}
                      <p className="mt-0.5 text-[12px] text-slate-500">{qtyToInput(l.qtyHundredths)} × {money(l.unitPriceCents)}{l.taxable ? "" : " · no HST"}</p>
                    </div>
                    <p className="shrink-0 text-[14px] font-medium tabular-nums text-white">{money(Math.round((l.qtyHundredths * l.unitPriceCents) / 100))}</p>
                  </li>
                ))}
              </ul>
              <dl className="space-y-1 border-t border-white/[0.06] px-4 py-3 text-[13.5px]">
                <div className="flex justify-between"><dt className="text-slate-400">Subtotal</dt><dd className="tabular-nums text-slate-100">{money(inv.subtotalCents)}</dd></div>
                <div className="flex justify-between"><dt className="text-slate-400">HST (13%)</dt><dd className="tabular-nums text-slate-100">{money(inv.taxCents)}</dd></div>
                <div className="flex justify-between text-[15px] font-semibold"><dt className="text-white">Total</dt><dd className="tabular-nums text-white">{money(inv.totalCents)}</dd></div>
              </dl>
              {(inv.message || inv.terms) && (
                <div className="space-y-2 border-t border-white/[0.06] px-4 py-3 text-[13px] text-slate-300">
                  {inv.message && <p className="whitespace-pre-wrap">{inv.message}</p>}
                  {inv.terms && <p className="whitespace-pre-wrap text-[12.5px] text-slate-500">{inv.terms}</p>}
                </div>
              )}
              <p className="border-t border-white/[0.06] px-4 py-2.5 text-[12px] text-slate-500">A sent invoice is locked so it always matches what the client received. To change it, void it and issue a new one.</p>
            </Panel>
          )}

          {inv.status !== "void" && inv.status !== "paid" && (
            <Panel title={draft ? "Send to the client" : "Send again"} icon={<Send className="h-4 w-4 text-slate-500" />}>
              <ActionForm action={sendInvoiceAction} confirm={live ? `Send invoice #${inv.number} for ${money(inv.totalCents - inv.paidCents)} to ${clientName(inv.customer)}?` : undefined}>
                <input type="hidden" name="id" value={inv.id} />
                <div className="flex flex-wrap gap-x-5 gap-y-2">
                  <label className={`flex min-h-10 items-center gap-2 text-[13.5px] ${inv.customer.email ? "text-slate-200" : "text-slate-600"}`}>
                    <input type="checkbox" name="email" defaultChecked={!!inv.customer.email} disabled={!inv.customer.email} className="h-5 w-5" /> Email{inv.customer.email ? "" : " (no address on file)"}
                  </label>
                  <label className={`flex min-h-10 items-center gap-2 text-[13.5px] ${canText ? "text-slate-200" : "text-slate-600"}`}>
                    <input type="checkbox" name="sms" defaultChecked={canText && !inv.customer.email} disabled={!canText} className="h-5 w-5" /> Text{canText ? "" : inv.customer.phone ? " (client replied STOP to texts)" : " (no mobile number)"}
                  </label>
                </div>
                <SubmitButton className={`${adminBtn.primary} mt-2`}><Send className="h-3.5 w-3.5" /> {draft ? "Send invoice" : "Send again"}</SubmitButton>
              </ActionForm>
              {!live && (
                <p className="mt-2 rounded-md border border-sky-400/20 bg-sky-400/[0.06] p-2.5 text-[12.5px] text-sky-100/90">
                  Test mode: this will go to the owner, not the client{source !== "crm" ? " (Invoices are still on Jobber)" : ""}. Change it in <Link href="/admin/crm/settings" className="underline">CRM Settings</Link> when you are ready.
                </p>
              )}
              {draft && (
                <div className="mt-3 flex flex-wrap gap-2 border-t border-white/[0.06] pt-3">
                  <ActionForm action={markSentAction} quiet>
                    <input type="hidden" name="id" value={inv.id} />
                    <SubmitButton className={adminBtn.secondary}>Mark as sent (no message)</SubmitButton>
                  </ActionForm>
                  <ActionForm action={deleteDraftAction} confirm="Delete this draft? The visits on it go back to Ready to invoice.">
                    <input type="hidden" name="id" value={inv.id} />
                    <SubmitButton className={btnGhost}>Delete draft</SubmitButton>
                  </ActionForm>
                </div>
              )}
            </Panel>
          )}

          <Panel title="Payments" subtitle={inv.payments.length ? `${inv.payments.length} on record` : undefined}>
            {inv.payments.length === 0 ? (
              <p className="text-[13px] text-slate-400">Nothing received yet.</p>
            ) : (
              <ul className="divide-y divide-white/[0.05]">
                {inv.payments.map((p) => {
                  const left = p.amountCents > 0 && p.method !== "credit" ? p.amountCents - refundedOf(p.id) : 0;
                  return (
                    <li key={p.id} className="py-2.5">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-[13.5px] text-slate-100">{p.amountCents < 0 ? "Refund" : METHOD_LABEL[p.method] ?? p.method}{p.reference ? <span className="text-slate-400"> · {p.reference}</span> : null}</p>
                          <p className="text-[12px] text-slate-500">{p.method === "card" ? dayTime(p.receivedAt) : day(p.receivedAt)}{p.createdByName ? ` · ${p.createdByName}` : ""}{p.note ? ` · ${p.note}` : ""}</p>
                          {p.amountCents > 0 && p.appliedCents < p.amountCents && p.method !== "credit" && <p className="text-[12px] text-sky-300">{money(p.amountCents - p.appliedCents)} of this went to client credit</p>}
                          {p.qboError && <p className="text-[12px] text-rose-300">QuickBooks: {p.qboError}</p>}
                        </div>
                        <p className={`shrink-0 text-[14px] font-semibold tabular-nums ${p.amountCents < 0 ? "text-rose-300" : "text-emerald-300"}`}>{money(p.amountCents)}</p>
                      </div>
                      {owner && left > 0 && (
                        <details className="mt-1.5">
                          <summary className="cursor-pointer text-[12px] text-slate-400 hover:text-white">Record a refund</summary>
                          <ActionForm action={refundAction} confirm="Record this refund? It reopens the balance on the invoice." className="mt-2">
                            <input type="hidden" name="paymentId" value={p.id} /><input type="hidden" name="invoiceId" value={inv.id} />
                            <div className="grid gap-2 sm:grid-cols-[140px_1fr_auto]">
                              <input aria-label="Refund amount" name="amount" className={input} inputMode="decimal" defaultValue={centsToInput(left)} />
                              <input aria-label="Reason for the refund" name="why" className={input} placeholder="Why" maxLength={200} />
                              <SubmitButton className={`${btnDanger} h-10`}>Record refund</SubmitButton>
                            </div>
                            <p className={hint}>{p.method === "card" ? "For a card payment, make the refund in Stripe instead: it records itself here." : "This only records it. Send the money back yourself."}</p>
                          </ActionForm>
                        </details>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </Panel>

          <Panel title="Activity">
            <ActivityList rows={activity} />
          </Panel>
        </div>

        <div className="space-y-5">
          <Panel title="Balance">
            <dl className="space-y-1.5 text-[13.5px]">
              <div className="flex justify-between"><dt className="text-slate-400">Total</dt><dd className="tabular-nums text-slate-100">{money(inv.totalCents)}</dd></div>
              <div className="flex justify-between"><dt className="text-slate-400">Paid</dt><dd className="tabular-nums text-slate-100">{money(inv.paidCents)}</dd></div>
              <div className="flex justify-between border-t border-white/[0.06] pt-1.5 text-[16px] font-semibold"><dt className="text-white">{draft ? "Will be due" : "Owing"}</dt><dd className={`tabular-nums ${view === "overdue" ? "text-rose-300" : "text-white"}`}>{money(draft ? inv.totalCents : owed)}</dd></div>
            </dl>
            {inv.dueDate && inv.status !== "paid" && inv.status !== "void" && <p className={hint}>{view === "overdue" ? "Was due" : "Due"} {dayLong(inv.dueDate)}</p>}
            {inv.installment && <p className={hint}>From the payment schedule: {inv.installment.label}</p>}
            {inv.visits.length > 0 && (
              <p className={hint}>
                Covers {inv.visits.length} visit{inv.visits.length === 1 ? "" : "s"}:{" "}
                {inv.visits.map((v, i) => <span key={v.id}>{i ? ", " : ""}<Link href={`/admin/crm/visits/${v.id}`} className="text-slate-300 hover:text-white">{v.date ?? "no date"}</Link></span>)}
              </p>
            )}
            {open && inv.kind !== "deposit" && credit > 0 && (
              <ActionForm action={applyCreditAction} className="mt-3 rounded-md border border-emerald-400/25 bg-emerald-400/[0.07] p-2.5">
                <input type="hidden" name="id" value={inv.id} />
                <p className="text-[13px] text-emerald-100">This client has {money(credit)} of credit.</p>
                <SubmitButton className={`${adminBtn.secondary} mt-2`}>Use {money(Math.min(credit, owed))} on this invoice</SubmitButton>
              </ActionForm>
            )}
            {inv.kind === "deposit" && <p className={hint}>When this deposit is paid, the same amount becomes client credit to use on the final invoice.</p>}
          </Panel>

          {inv.status !== "void" && (draft || open) && (
            <Panel title="Record a payment" subtitle="E-transfer, cash or cheque">
              <ActionForm action={recordPaymentAction} resetOnOk>
                <input type="hidden" name="customerId" value={inv.customerId} /><input type="hidden" name="invoiceId" value={inv.id} />
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className={label} htmlFor="pay-amount">Amount</label>
                    <input id="pay-amount" name="amount" className={input} inputMode="decimal" defaultValue={centsToInput(draft ? inv.totalCents : owed)} />
                  </div>
                  <div>
                    <label className={label} htmlFor="pay-method">How</label>
                    <select id="pay-method" name="method" className={input} defaultValue="etransfer">
                      {PAYMENT_METHODS.filter((m) => m !== "card").map((m) => <option key={m} value={m}>{METHOD_LABEL[m]}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className={label} htmlFor="pay-date">Received on</label>
                    <input id="pay-date" name="receivedOn" type="date" className={input} defaultValue={today} max={today} />
                  </div>
                  <div>
                    <label className={label} htmlFor="pay-ref">Reference</label>
                    <input id="pay-ref" name="reference" className={input} placeholder="Cheque #, e-transfer code" maxLength={120} />
                  </div>
                </div>
                <SubmitButton className={`${adminBtn.primary} mt-3`}>Record payment</SubmitButton>
                <p className={hint}>Less than the balance leaves the invoice partly paid. More than the balance becomes client credit.{draft ? " Recording a payment marks this draft as sent." : ""}</p>
              </ActionForm>
            </Panel>
          )}

          {open && stripeConfigured() && cards.length > 0 && owed >= 50 && (
            <Panel title="Card on file" icon={<CreditCard className="h-4 w-4 text-slate-500" />}>
              <ul className="space-y-2">
                {cards.map((c) => (
                  <li key={c.id}>
                    <ActionForm action={chargeCardAction} confirm={`Charge ${money(owed)} to the ${c.brand} ending ${c.last4}?`}>
                      <input type="hidden" name="id" value={inv.id} /><input type="hidden" name="paymentMethodId" value={c.id} />
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-[13.5px] capitalize text-slate-200">{c.brand} ending {c.last4} <span className="text-slate-500">· {c.exp}</span></p>
                        <SubmitButton className={adminBtn.secondary}>Charge {money(owed)}</SubmitButton>
                      </div>
                    </ActionForm>
                  </li>
                ))}
              </ul>
              <p className={hint}>The client chose to keep this card on file. Only charge it for an invoice they have been sent.</p>
            </Panel>
          )}

          {path && !draft && inv.status !== "void" && (
            <Panel title="Client link">
              <CopyLink url={`${siteOrigin()}${path}`} label="Where the client sees and pays this invoice" />
              <p className={hint}>{stripeConfigured() ? "They can pay by card there." : "Card payment is not set up yet, so the page shows your payment instructions only."} Opening it while signed in does not count as the client opening it.</p>
            </Panel>
          )}

          {inv.kind === "standard" && !draft && (qbo.connected || inv.qboInvoiceId) && (
            <Panel title="QuickBooks">
              {inv.qboError ? (
                <p className="text-[13px] text-rose-300">{inv.qboError}</p>
              ) : inv.qboInvoiceId ? (
                <p className="text-[13px] text-emerald-300">In QuickBooks since {day(inv.qboSyncedAt)}.</p>
              ) : (
                <p className="text-[13px] text-slate-400">{qbo.settings.on ? "Waiting for the next sync." : "The QuickBooks sync is switched off."}</p>
              )}
            </Panel>
          )}

          {!draft && inv.status !== "void" && (
            <Panel title="Void this invoice">
              {inv.paidCents !== 0 ? (
                <p className="text-[13px] text-slate-400">This invoice has payments on it. Refund them first, then it can be voided.</p>
              ) : (
                <ActionForm action={voidInvoiceAction} confirm={`Void invoice #${inv.number}? The client's link stops working. This cannot be undone.`}>
                  <input type="hidden" name="id" value={inv.id} />
                  <label className={label} htmlFor="void-reason">Why (kept on record)</label>
                  <input id="void-reason" name="reason" className={input} maxLength={300} placeholder="Wrong price, duplicate, client cancelled" />
                  <SubmitButton className={`${btnDanger} mt-2`}>Void invoice</SubmitButton>
                </ActionForm>
              )}
              <p className={hint}>Nothing is deleted. The number is kept, and the visits on it can be invoiced again.</p>
            </Panel>
          )}
        </div>
      </div>
    </div>
  );
}
