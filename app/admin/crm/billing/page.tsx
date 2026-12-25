import Link from "next/link";
import { BookOpen, CreditCard, Receipt } from "lucide-react";
import { getDb } from "@/lib/db";
import { NotConfigured } from "@/components/admin/not-configured";
import { Badge, PageHeader, Panel, adminBtn } from "@/components/admin/page-header";
import { ActionForm, SubmitButton } from "@/components/admin/crm/action-form";
import { CopyLink } from "@/components/admin/crm/copy-link";
import { OwnerOnly } from "@/components/admin/crm/owner-only";
import { btnDanger, hint, input, label, textarea } from "@/components/admin/crm/styles";
import { getCrmActor, requireCrm } from "@/lib/crm/access";
import { dayTime } from "@/lib/crm/format";
import { billingSettings, jobberLastInvoiceNumber } from "@/lib/crm/invoices";
import { siteOrigin } from "@/lib/crm/links";
import { qboBacklog, qboLists, qboRedirectUri, qboStatus, type QboLists } from "@/lib/crm/qbo";
import { DIVISIONS, DIVISION_LABEL } from "@/lib/crm/schedule-shared";
import { stripeConfigured, stripeTestMode, stripeWebhookConfigured } from "@/lib/crm/stripe";
import { qboDisconnectAction, qboSyncNowAction, saveBillingAction, saveQboSettingsAction, setQboSyncAction } from "../invoice-actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Billing setup" };

const ON = "border-emerald-400/30 bg-emerald-400/10 text-emerald-200";
const OFF = "border-white/10 bg-white/[0.04] text-slate-400";
const WARN = "border-amber-400/30 bg-amber-400/10 text-amber-200";

const QBO_NOTE: Record<string, { ok: boolean; text: string }> = {
  connected: { ok: true, text: "QuickBooks is connected. Pick the item and tax codes below, then switch the sync on." },
  declined: { ok: false, text: "The connection was cancelled on the QuickBooks side. Nothing changed." },
  state: { ok: false, text: "That sign-in could not be verified. Press Connect and try again." },
  failed: { ok: false, text: "QuickBooks did not finish connecting. Check the keys in Vercel and try again." },
  keys: { ok: false, text: "The QuickBooks keys are not set in Vercel yet." },
  owner: { ok: false, text: "Only an owner sign-in can connect QuickBooks." },
};

export default async function BillingPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireCrm();
  const db = getDb();
  if (!db) return <NotConfigured service="Database" reason="The CRM needs the database." envVars={["DATABASE_URL"]} />;
  const actor = await getCrmActor();
  if (actor?.kind !== "owner") return <OwnerOnly what="Billing setup" />;
  const sp = await searchParams;
  const note = typeof sp.qbo === "string" ? QBO_NOTE[sp.qbo] : undefined;
  const [billing, qbo, backlog, jobberLast] = await Promise.all([billingSettings(db), qboStatus(db), qboBacklog(db), jobberLastInvoiceNumber(db)]);
  let lists: QboLists | null = null;
  let listError = "";
  if (qbo.configured && qbo.connected && !qbo.broken) {
    try {
      lists = await qboLists(db);
    } catch (e) {
      listError = e instanceof Error ? e.message : "QuickBooks could not be reached";
    }
  }
  const stripeOn = stripeConfigured();
  const hookOn = stripeWebhookConfigured();

  return (
    <div className="max-w-4xl space-y-5">
      <PageHeader title="Billing setup" description="Payment terms, card payments and the QuickBooks sync" actions={<Link href="/admin/crm/invoices" className={adminBtn.secondary}>Invoices</Link>} />

      <Panel title="Terms and numbering" icon={<Receipt className="h-4 w-4 text-slate-500" />}>
        <ActionForm action={saveBillingAction}>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label className={label} htmlFor="bill-res">Homes: days to pay</label>
              <input id="bill-res" name="residentialDays" className={input} inputMode="numeric" defaultValue={billing.residentialDays} />
              <p className={hint}>0 = due on receipt</p>
            </div>
            <div>
              <label className={label} htmlFor="bill-com">Businesses: days to pay</label>
              <input id="bill-com" name="commercialDays" className={input} inputMode="numeric" defaultValue={billing.commercialDays} />
            </div>
            <div>
              <label className={label} htmlFor="bill-start">First invoice number</label>
              <input id="bill-start" name="startNumber" className={input} inputMode="numeric" defaultValue={billing.startNumber} />
              <p className={hint}>{jobberLast > 0 ? `Jobber's highest number in the last import is ${jobberLast}. Invoices here are always numbered above it, and above this.` : "Invoices here are always numbered above Jobber's highest number, once the Jobber import has run."}</p>
            </div>
            <div>
              <label className={label} htmlFor="bill-lead">Draft instalments this many days early</label>
              <input id="bill-lead" name="installmentLeadDays" className={input} inputMode="numeric" defaultValue={billing.installmentLeadDays} />
            </div>
          </div>
          <div className="mt-3">
            <label className={label} htmlFor="bill-overdue">Past-due reminders: days after the due date</label>
            <input id="bill-overdue" name="overdueDays" className={input} defaultValue={billing.overdueDays.join(", ")} placeholder="3, 10, 21" />
            <p className={hint}>
              Used only when &quot;Overdue invoice reminders&quot; is switched on in <Link href="/admin/crm/messages" className="text-primary hover:underline">Reminders &amp; Wording</Link>. Each reminder goes out once. Receipts are switched on there too.
            </p>
          </div>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <div>
              <label className={label} htmlFor="bill-how">How to pay (shown on every invoice page)</label>
              <textarea id="bill-how" name="payInstructions" className={textarea} rows={4} defaultValue={billing.payInstructions} maxLength={1000} placeholder="E-transfer to the address on your invoice email. Cheques payable to the business name. Cash to the crew lead." />
              <p className={hint}>This text is public to anyone holding an invoice link. Do not put passwords or security answers in it.</p>
            </div>
            <div>
              <label className={label} htmlFor="bill-terms">Terms printed on new invoices</label>
              <textarea id="bill-terms" name="terms" className={textarea} rows={4} defaultValue={billing.terms} maxLength={2000} placeholder="Thank you for your business. Your HST number goes here." />
            </div>
          </div>
          <SubmitButton className={`${adminBtn.primary} mt-3`}>Save</SubmitButton>
        </ActionForm>
      </Panel>

      <Panel title="Card payments (Stripe)" icon={<CreditCard className="h-4 w-4 text-slate-500" />} action={<Badge cls={stripeOn && hookOn ? (stripeTestMode() ? WARN : ON) : OFF}>{stripeOn && hookOn ? (stripeTestMode() ? "Test keys" : "Ready") : "Not set up"}</Badge>}>
        <ul className="space-y-1.5 text-[13px]">
          <li className={stripeOn ? "text-emerald-300" : "text-slate-400"}>{stripeOn ? "Done" : "To do"}: STRIPE_SECRET_KEY is {stripeOn ? "set" : "not set"} in Vercel.</li>
          <li className={hookOn ? "text-emerald-300" : "text-slate-400"}>{hookOn ? "Done" : "To do"}: STRIPE_WEBHOOK_SECRET is {hookOn ? "set" : "not set"} in Vercel.</li>
        </ul>
        {stripeOn && !hookOn && <p className="mt-2 rounded-md border border-amber-400/25 bg-amber-400/[0.07] p-2.5 text-[12.5px] text-amber-100">Clients can pay, but payments will not be recorded here until the webhook secret is set. Finish the setup before sending invoices.</p>}
        <div className="mt-3">
          <CopyLink url={`${siteOrigin()}/api/crm/stripe`} label="Webhook address to add in Stripe (Developers, Webhooks)" />
          <p className={hint}>Send these events: payment_intent.succeeded, checkout.session.completed, charge.refunded. Stripe then shows a signing secret (starts with whsec_): that is STRIPE_WEBHOOK_SECRET. Never paste keys into chat or email; enter them in Vercel only.</p>
        </div>
        <p className={hint}>Card numbers never touch this site. Clients pay on Stripe&apos;s page, and a saved card is kept by Stripe. Refund card payments in Stripe: they record themselves here.</p>
      </Panel>

      <Panel
        title="QuickBooks Online"
        icon={<BookOpen className="h-4 w-4 text-slate-500" />}
        action={<Badge cls={qbo.settings.on ? ON : qbo.connected ? WARN : OFF}>{qbo.settings.on ? "Sync ON" : qbo.connected ? "Connected, sync off" : "Not connected"}</Badge>}
        subtitle="One way: sent invoices and payments are copied to QuickBooks. Nothing is read back."
      >
        {note && <p className={`mb-3 rounded-md border p-2.5 text-[12.5px] ${note.ok ? "border-emerald-400/25 bg-emerald-400/[0.07] text-emerald-100" : "border-rose-400/25 bg-rose-400/[0.07] text-rose-100"}`}>{note.text}</p>}
        {!qbo.configured ? (
          <div className="text-[13px] text-slate-300">
            <p>To do: create an app at developer.intuit.com, then set QBO_CLIENT_ID and QBO_CLIENT_SECRET in Vercel.</p>
            <div className="mt-2"><CopyLink url={qboRedirectUri()} label="Redirect address to enter in the Intuit app" /></div>
            <p className={hint}>To practise on a test company first, also set QBO_ENV to sandbox.</p>
          </div>
        ) : !qbo.connected ? (
          <div>
            <a href="/api/crm/qbo/connect" className={adminBtn.primary}>Connect QuickBooks</a>
            <p className={hint}>You will sign in on Intuit&apos;s page and choose the company. {qbo.sandbox ? "QBO_ENV is sandbox: this connects a test company." : ""}</p>
            <div className="mt-2"><CopyLink url={qboRedirectUri()} label="Redirect address the Intuit app must list" /></div>
          </div>
        ) : (
          <div className="space-y-4">
            <p className="text-[13px] text-slate-300">
              Connected{lists?.company ? ` to ${lists.company}` : ""}{qbo.connectedBy ? ` by ${qbo.connectedBy}` : ""}{qbo.connectedAt ? ` on ${dayTime(qbo.connectedAt)}` : ""}.{qbo.sandbox ? " This is a sandbox (test) company." : ""}
            </p>
            {(qbo.broken || listError) && <p className="rounded-md border border-rose-400/25 bg-rose-400/[0.07] p-2.5 text-[12.5px] text-rose-100">{qbo.broken ?? listError} <a href="/api/crm/qbo/connect" className="underline">Connect again</a>.</p>}

            {lists && (
              <ActionForm action={saveQboSettingsAction}>
                <div className="grid gap-3 sm:grid-cols-3">
                  <div>
                    <label className={label} htmlFor="qbo-item">Product/service for invoice lines</label>
                    <select id="qbo-item" name="itemId" className={input} defaultValue={qbo.settings.itemId}>
                      <option value="">Choose</option>
                      {lists.items.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className={label} htmlFor="qbo-tax">Tax code for lines with HST</label>
                    <select id="qbo-tax" name="taxableCode" className={input} defaultValue={qbo.settings.taxableCode}>
                      <option value="">Choose</option>
                      {lists.taxCodes.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className={label} htmlFor="qbo-exempt">Tax code for lines with no HST</label>
                    <select id="qbo-exempt" name="exemptCode" className={input} defaultValue={qbo.settings.exemptCode}>
                      <option value="">Choose</option>
                      {lists.taxCodes.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
                    </select>
                  </div>
                </div>
                <details className="mt-3">
                  <summary className="cursor-pointer text-[12.5px] text-slate-400 hover:text-white">Use a different product/service per service type (optional)</summary>
                  <div className="mt-2 grid gap-3 sm:grid-cols-3">
                    {DIVISIONS.map((d) => (
                      <div key={d}>
                        <label className={label} htmlFor={`qbo-item-${d}`}>{DIVISION_LABEL[d]}</label>
                        <select id={`qbo-item-${d}`} name={`item_${d}`} className={input} defaultValue={qbo.settings.itemByDivision[d] ?? ""}>
                          <option value="">Same as above</option>
                          {lists.items.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
                        </select>
                      </div>
                    ))}
                  </div>
                </details>
                <SubmitButton className={`${adminBtn.secondary} mt-3`}>Save choices</SubmitButton>
                <p className={hint}>Ask your bookkeeper which item and tax codes to use. If the total QuickBooks works out differs from the invoice, the invoice is flagged here.</p>
              </ActionForm>
            )}

            <div className="border-t border-white/[0.06] pt-3">
              <p className="text-[13px] text-slate-300">
                Waiting to go over: {backlog.invoices} invoice{backlog.invoices === 1 ? "" : "s"}, {backlog.payments} payment{backlog.payments === 1 ? "" : "s"}.
                {backlog.errors > 0 && <span className="text-rose-300"> {backlog.errors} with a problem (open the invoice to see why).</span>}
                {backlog.lastRun && <span className="text-slate-500"> Last run {dayTime(backlog.lastRun.at)}.</span>}
              </p>
              {backlog.refunds > 0 && <p className={hint}>{backlog.refunds} refund{backlog.refunds === 1 ? " is" : "s are"} on record here. Refunds are not sent to QuickBooks: enter them there by hand (see <Link href="/admin/crm/payments?show=refunds" className="text-primary hover:underline">Refunds</Link>).</p>}
              <p className={hint}>Deposits and overpayments go over as an unapplied customer payment. Apply them to the final invoice in QuickBooks.</p>
              {qbo.settings.on ? (
                <div className="mt-3 flex flex-wrap gap-2">
                  <ActionForm action={qboSyncNowAction}><SubmitButton className={adminBtn.primary}>Sync now</SubmitButton></ActionForm>
                  <ActionForm action={setQboSyncAction}><input type="hidden" name="to" value="off" /><SubmitButton className={adminBtn.secondary}>Switch the sync off</SubmitButton></ActionForm>
                </div>
              ) : (
                <ActionForm action={setQboSyncAction} className="mt-3">
                  <input type="hidden" name="to" value="on" />
                  <label className={label} htmlFor="qbo-confirm">Type ON to start copying invoices and payments to QuickBooks</label>
                  <div className="flex gap-2">
                    <input id="qbo-confirm" name="confirm" className={`${input} max-w-[120px]`} autoComplete="off" placeholder="ON" disabled={!qbo.ready} />
                    <SubmitButton className={`${adminBtn.primary} h-10`}>Switch the sync on</SubmitButton>
                  </div>
                  <p className={hint}>{qbo.ready ? "Everything sent from here on, and anything already sent and not yet in QuickBooks, goes over at the next run (each morning) or when you press Sync now. If Jobber already sends the same invoices to QuickBooks, switch that off first or you will have doubles." : "Pick the item and both tax codes first."}</p>
                </ActionForm>
              )}
            </div>

            <ActionForm action={qboDisconnectAction} confirm="Disconnect QuickBooks? The sync is switched off. What was already sent stays in QuickBooks." className="border-t border-white/[0.06] pt-3">
              <SubmitButton className={btnDanger}>Disconnect QuickBooks</SubmitButton>
            </ActionForm>
          </div>
        )}
      </Panel>
    </div>
  );
}
