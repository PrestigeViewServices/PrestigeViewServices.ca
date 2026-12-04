import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { CalendarDays, ChevronRight, FileText, Receipt } from "lucide-react";
import { HubRequest } from "@/components/crm-public/hub-request";
import { PublicNotice, PublicShell } from "@/components/crm-public/shell";
import { getDb } from "@/lib/db";
import { rateLimit } from "@/lib/rate-limit";
import { money, oneLineAddress } from "@/lib/crm/format";
import { INVOICE_OPEN, isOverdue } from "@/lib/crm/invoice-shared";
import { checkHubToken, invoicePath, parseSlug, quotePath } from "@/lib/crm/links";
import { QUOTE_OPEN, SERVICE_OPTIONS, isExpired, torontoDay } from "@/lib/crm/quote-shared";
import { VISIT_OPEN, dayLong, windowLabel } from "@/lib/crm/schedule-shared";
import { servicesClientHas } from "@/lib/crm/cross-sell";

export const dynamic = "force-dynamic";

/**
 * The client hub: one private page per client showing their upcoming visits,
 * quotes waiting on them, invoices to pay, and a way to ask for more work.
 * No sign-in: the secret link is the key, and staff can cancel it any time.
 * No prices beyond the client's own quotes and invoices, no staff notes.
 */
export const metadata: Metadata = {
  title: "Your account",
  robots: { index: false, follow: false, nocache: true },
  referrer: "no-referrer",
};

export default async function ClientHubPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const gone = <PublicNotice title="This link is no longer valid">Call us and we will send you a new one.</PublicNotice>;
  const h = await headers();
  const ip = h.get("x-real-ip") || (h.get("x-forwarded-for") ?? "").split(",")[0].trim() || "unknown";
  if (!(await rateLimit("crm-hub-view", ip, 60, 600)).ok) {
    return <PublicNotice title="Too many tries">Please wait a few minutes and open your link again, or call us.</PublicNotice>;
  }
  const parsed = parseSlug(slug);
  const db = getDb();
  if (!parsed || !db) return gone;
  const client = await db.customer.findUnique({
    where: { id: parsed.id },
    select: { id: true, firstName: true, hubLinkVersion: true, archivedAt: true, properties: { where: { archivedAt: null }, orderBy: { createdAt: "asc" }, select: { id: true, streetAddress: true, street2: true, city: true } } },
  });
  if (!client || client.archivedAt || !checkHubToken(client.id, client.hubLinkVersion, parsed.token)) return gone;

  const today = torontoDay();
  const [visits, quotes, invoices, have] = await Promise.all([
    db.crmVisit.findMany({
      where: { customerId: client.id, status: { in: VISIT_OPEN }, date: { gte: today } },
      orderBy: [{ date: "asc" }, { windowStart: "asc" }],
      take: 8,
      select: { id: true, title: true, date: true, windowStart: true, windowEnd: true, property: { select: { streetAddress: true, street2: true, city: true } } },
    }),
    db.crmQuote.findMany({ where: { customerId: client.id, status: { in: QUOTE_OPEN } }, orderBy: { sentAt: "desc" }, take: 10, select: { id: true, number: true, title: true, totalCents: true, linkVersion: true, validUntil: true } }),
    db.crmInvoice.findMany({ where: { customerId: client.id, status: { in: [...INVOICE_OPEN, "paid"] } }, orderBy: { number: "desc" }, take: 12, select: { id: true, number: true, title: true, status: true, totalCents: true, paidCents: true, dueDate: true, linkVersion: true } }),
    servicesClientHas(db, client.id),
  ]);
  const openQuotes = quotes.filter((q) => !isExpired(q.validUntil));
  const owing = invoices.filter((i) => INVOICE_OPEN.includes(i.status));
  const paid = invoices.filter((i) => i.status === "paid").slice(0, 4);
  const owed = owing.reduce((a, i) => a + Math.max(0, i.totalCents - i.paidCents), 0);
  const card = "rounded-2xl border border-slate-200 bg-white";
  const row = "flex min-h-14 items-center justify-between gap-3 p-4 hover:bg-slate-50";
  const h2 = "mb-2 flex items-center gap-2 text-[13px] font-semibold uppercase tracking-wide text-slate-500";

  return (
    <PublicShell>
      <h1 className="text-[26px] font-bold leading-tight text-slate-900 sm:text-[30px]">Hi {client.firstName}</h1>
      <p className="mt-1 text-[15px] text-slate-600">Everything on your account with us, in one place. Keep this link private: anyone with it can see this page.</p>

      {owed > 0 && (
        <div className="mt-5 rounded-2xl border border-amber-200 bg-amber-50 p-4">
          <p className="text-[16px] font-semibold text-amber-950">You have {money(owed)} to pay</p>
          <p className="text-[14px] text-amber-900">Tap an invoice below to see it and pay.</p>
        </div>
      )}

      <section className="mt-6">
        <h2 className={h2}><CalendarDays className="h-4 w-4" /> Upcoming visits</h2>
        {visits.length === 0 ? (
          <p className={`${card} p-4 text-[15px] text-slate-600`}>Nothing booked right now.</p>
        ) : (
          <ul className={`${card} divide-y divide-slate-200`}>
            {visits.map((v) => (
              <li key={v.id} className="p-4">
                <p className="text-[16px] font-semibold text-slate-900">{v.date ? dayLong(v.date) : "Date to be set"}{windowLabel(v.windowStart, v.windowEnd) ? ` · ${windowLabel(v.windowStart, v.windowEnd)}` : ""}</p>
                <p className="text-[14.5px] text-slate-600">{v.title}{v.property ? ` · ${oneLineAddress(v.property)}` : ""}</p>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-1.5 text-[12.5px] text-slate-500">Times can shift with the weather. We will let you know if yours changes.</p>
      </section>

      {openQuotes.length > 0 && (
        <section className="mt-6">
          <h2 className={h2}><FileText className="h-4 w-4" /> Quotes waiting on you</h2>
          <ul className={`${card} divide-y divide-slate-200 overflow-hidden`}>
            {openQuotes.map((q) => {
              const path = quotePath(q.id, q.linkVersion);
              return (
                <li key={q.id}>
                  <Link href={path ?? "#"} className={row}>
                    <span className="min-w-0">
                      <span className="block truncate text-[16px] font-semibold text-slate-900">{q.title}</span>
                      <span className="block text-[14px] text-slate-600">Quote #{q.number} · {money(q.totalCents)}</span>
                    </span>
                    <span className="inline-flex shrink-0 items-center gap-1 text-[14.5px] font-semibold text-blue-700">Review <ChevronRight className="h-4 w-4" /></span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <section className="mt-6">
        <h2 className={h2}><Receipt className="h-4 w-4" /> Invoices</h2>
        {owing.length + paid.length === 0 ? (
          <p className={`${card} p-4 text-[15px] text-slate-600`}>No invoices yet.</p>
        ) : (
          <ul className={`${card} divide-y divide-slate-200 overflow-hidden`}>
            {[...owing, ...paid].map((i) => {
              const path = invoicePath(i.id, i.linkVersion);
              const open = INVOICE_OPEN.includes(i.status);
              const late = isOverdue(i, today);
              return (
                <li key={i.id}>
                  <Link href={path ?? "#"} className={row}>
                    <span className="min-w-0">
                      <span className="block truncate text-[16px] font-semibold text-slate-900">{i.title}</span>
                      <span className={`block text-[14px] ${late ? "font-medium text-rose-700" : "text-slate-600"}`}>
                        Invoice #{i.number} · {open ? `${money(Math.max(0, i.totalCents - i.paidCents))} ${late ? "past due" : "to pay"}` : `${money(i.totalCents)} paid`}
                      </span>
                    </span>
                    <span className={`inline-flex shrink-0 items-center gap-1 text-[14.5px] font-semibold ${open ? "text-blue-700" : "text-slate-500"}`}>{open ? "Pay" : "View"} <ChevronRight className="h-4 w-4" /></span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className="mt-6">
        <h2 className={h2}>Need something else done?</h2>
        <div className={`${card} p-4`}>
          <HubRequest slug={slug} services={[...SERVICE_OPTIONS]} have={have} properties={client.properties.map((p) => ({ id: p.id, label: oneLineAddress(p) }))} />
        </div>
      </section>
    </PublicShell>
  );
}
