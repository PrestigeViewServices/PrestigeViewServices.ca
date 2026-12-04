import type { Metadata } from "next";
import { headers } from "next/headers";
import { CheckCircle2 } from "lucide-react";
import { PayButton } from "@/components/crm-public/pay-button";
import { PublicNotice, PublicShell, publicPhoneHref } from "@/components/crm-public/shell";
import { getDb } from "@/lib/db";
import { rateLimit } from "@/lib/rate-limit";
import { siteConfig } from "@/lib/site";
import { getCrmActor } from "@/lib/crm/access";
import { clientName } from "@/lib/crm/client-shared";
import { day, money, oneLineAddress } from "@/lib/crm/format";
import { METHOD_LABEL, isOverdue } from "@/lib/crm/invoice-shared";
import { billingSettings, markInvoiceViewed } from "@/lib/crm/invoices";
import { checkInvoiceToken, parseSlug } from "@/lib/crm/links";
import { qtyToInput } from "@/lib/crm/quote-math";
import { torontoDay } from "@/lib/crm/quote-shared";
import { dayLong } from "@/lib/crm/schedule-shared";
import { stripeConfigured } from "@/lib/crm/stripe";

export const dynamic = "force-dynamic";

/**
 * A client's invoice, opened from the secret link we sent them. No sign-in:
 * the link is the key. Search engines are told to stay out, the page sends
 * no referrer to anyone, and no analytics load here (see site-chrome.tsx).
 */
export const metadata: Metadata = {
  title: "Your invoice",
  robots: { index: false, follow: false, nocache: true },
  referrer: "no-referrer",
};

export default async function PublicInvoicePage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { slug } = await params;
  const sp = await searchParams;
  const gone = <PublicNotice title="This link is no longer valid">The invoice may have been updated since this link was sent. Call us and we will send you a new one.</PublicNotice>;

  const h = await headers();
  const ip = h.get("x-real-ip") || (h.get("x-forwarded-for") ?? "").split(",")[0].trim() || "unknown";
  if (!(await rateLimit("crm-invoice-view", ip, 60, 600)).ok) {
    return <PublicNotice title="Too many tries">Please wait a few minutes and open your link again, or call us.</PublicNotice>;
  }
  const parsed = parseSlug(slug);
  const db = getDb();
  if (!parsed || !db) return gone;

  const inv = await db.crmInvoice.findUnique({
    where: { id: parsed.id },
    include: {
      customer: { select: { firstName: true, lastName: true, companyName: true, kind: true } },
      property: { select: { streetAddress: true, street2: true, city: true } },
      lines: { orderBy: { sort: "asc" } },
      payments: { orderBy: { receivedAt: "asc" }, select: { id: true, amountCents: true, appliedCents: true, method: true, receivedAt: true } },
    },
  });
  // One answer for every kind of bad link, so a guess learns nothing. A draft is not ready to be seen.
  if (!inv || !checkInvoiceToken(inv.id, inv.linkVersion, parsed.token) || inv.status === "void" || inv.status === "draft") return gone;

  const staff = await getCrmActor().catch(() => null);
  const ua = h.get("user-agent") ?? "";
  const robot = !ua || /bot|crawl|spider|preview|scan|facebookexternalhit|whatsapp|slack|skype|safelinks|proofpoint|barracuda|mimecast|headless|curl|wget|python|okhttp|go-http/i.test(ua);
  if (!staff && !robot) await markInvoiceViewed(db, inv.id);

  const settings = await billingSettings(db);
  const owed = Math.max(0, inv.totalCents - inv.paidCents);
  const paid = inv.status === "paid";
  const late = isOverdue(inv, torontoDay());
  const justPaid = sp.paid === "1";
  const who = clientName(inv.customer);
  const applied = inv.payments.filter((p) => p.appliedCents !== 0);

  return (
    <PublicShell>
      {staff && (
        <p className="mb-4 rounded-lg border border-amber-300 bg-amber-50 p-3 text-[13.5px] text-amber-900">
          Staff preview. You are signed in, so this does not count as the client opening the invoice.
        </p>
      )}

      <div className="mb-5">
        <p className="text-[13px] font-semibold uppercase tracking-wide text-slate-500">Invoice #{inv.number}{inv.issueDate ? ` · ${dayLong(inv.issueDate)}` : ""}</p>
        <h1 className="mt-1 text-[26px] font-bold leading-tight text-slate-900 sm:text-[30px]">{inv.title}</h1>
        <p className="mt-1 text-[15px] text-slate-600">
          For {who}
          {inv.property && ` · ${oneLineAddress(inv.property)}`}
        </p>
      </div>

      {paid ? (
        <div className="mb-5 flex items-start gap-2.5 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-emerald-950">
          <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" />
          <div>
            <p className="text-[17px] font-semibold">Paid in full. Thank you!</p>
            {inv.paidAt && <p className="text-[14px]">Received {day(inv.paidAt)}.</p>}
          </div>
        </div>
      ) : justPaid ? (
        <div className="mb-5 rounded-2xl border border-sky-200 bg-sky-50 p-4 text-sky-950">
          <p className="text-[17px] font-semibold">Thank you. Your payment is going through.</p>
          <p className="text-[14px]">It can take a minute to show here. There is no need to pay again; refresh this page shortly to see it marked paid.</p>
        </div>
      ) : (
        <div className={`mb-5 rounded-2xl border p-4 ${late ? "border-rose-200 bg-rose-50" : "border-slate-200 bg-white"}`}>
          <p className="text-[13px] font-semibold uppercase tracking-wide text-slate-500">Amount due</p>
          <p className="mt-0.5 text-[34px] font-bold leading-none tabular-nums text-slate-900">{money(owed)}</p>
          <p className={`mt-1.5 text-[14.5px] ${late ? "font-medium text-rose-800" : "text-slate-600"}`}>
            {inv.dueDate ? (late ? `Was due ${dayLong(inv.dueDate)}` : inv.dueDate === inv.issueDate ? "Due on receipt" : `Due ${dayLong(inv.dueDate)}`) : "Due on receipt"}
          </p>
          {stripeConfigured() && owed >= 50 && (
            <div className="mt-4">
              <PayButton slug={slug} amount={money(owed)} />
            </div>
          )}
          {settings.payInstructions && (
            <div className="mt-4 border-t border-slate-200 pt-3">
              <p className="text-[13px] font-semibold uppercase tracking-wide text-slate-500">{stripeConfigured() ? "Other ways to pay" : "How to pay"}</p>
              <p className="mt-1 whitespace-pre-wrap text-[14.5px] leading-relaxed text-slate-700">{settings.payInstructions}</p>
            </div>
          )}
          {!stripeConfigured() && !settings.payInstructions && (
            <p className="mt-3 text-[14.5px] text-slate-700">To pay, call <a href={publicPhoneHref} className="font-semibold underline">{siteConfig.phoneDisplay}</a>.</p>
          )}
        </div>
      )}

      {inv.message && <p className="mb-5 whitespace-pre-wrap rounded-2xl border border-slate-200 bg-white p-4 text-[15px] leading-relaxed text-slate-700">{inv.message}</p>}

      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
        <ul className="divide-y divide-slate-200">
          {inv.lines.map((l) => (
            <li key={l.id} className="flex items-start justify-between gap-3 p-4">
              <div className="min-w-0">
                <p className="text-[15.5px] font-semibold text-slate-900">{l.name}</p>
                {l.description && <p className="mt-0.5 whitespace-pre-wrap text-[14px] text-slate-600">{l.description}</p>}
                {l.qtyHundredths !== 100 && <p className="mt-0.5 text-[13px] text-slate-500">{qtyToInput(l.qtyHundredths)} × {money(l.unitPriceCents)}</p>}
              </div>
              <p className="shrink-0 text-[15.5px] font-semibold tabular-nums text-slate-900">{money(Math.round((l.qtyHundredths * l.unitPriceCents) / 100))}</p>
            </li>
          ))}
        </ul>
        <dl className="space-y-1 border-t border-slate-200 bg-slate-50 p-4 text-[15px]">
          <div className="flex justify-between"><dt className="text-slate-600">Subtotal</dt><dd className="tabular-nums text-slate-900">{money(inv.subtotalCents)}</dd></div>
          <div className="flex justify-between"><dt className="text-slate-600">HST (13%)</dt><dd className="tabular-nums text-slate-900">{money(inv.taxCents)}</dd></div>
          <div className="flex justify-between text-[17px] font-bold"><dt className="text-slate-900">Total</dt><dd className="tabular-nums text-slate-900">{money(inv.totalCents)}</dd></div>
          {applied.map((p) => (
            <div key={p.id} className="flex justify-between text-slate-600">
              <dt>{p.appliedCents < 0 ? "Refunded" : p.method === "credit" ? "Credit applied" : `Paid by ${(METHOD_LABEL[p.method] ?? p.method).toLowerCase()}`} · {day(p.receivedAt)}</dt>
              <dd className="tabular-nums">{money(-p.appliedCents)}</dd>
            </div>
          ))}
          {applied.length > 0 && <div className="flex justify-between border-t border-slate-200 pt-1 text-[17px] font-bold"><dt className="text-slate-900">Balance</dt><dd className="tabular-nums text-slate-900">{money(owed)}</dd></div>}
        </dl>
      </section>

      {inv.terms && (
        <section className="mt-6">
          <h2 className="text-[13px] font-semibold uppercase tracking-wide text-slate-500">Terms</h2>
          <p className="mt-1 whitespace-pre-wrap text-[13.5px] leading-relaxed text-slate-600">{inv.terms}</p>
        </section>
      )}
    </PublicShell>
  );
}
