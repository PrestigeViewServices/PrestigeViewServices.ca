import type { Metadata } from "next";
import { headers } from "next/headers";
import Image from "next/image";
import { Phone } from "lucide-react";
import { QuoteClient } from "@/components/crm-public/quote-client";
import { getDb } from "@/lib/db";
import { notifyOwner } from "@/lib/notify";
import { rateLimit } from "@/lib/rate-limit";
import { siteConfig } from "@/lib/site";
import { getCrmActor } from "@/lib/crm/access";
import { clientName } from "@/lib/crm/client-shared";
import { day, money, oneLineAddress } from "@/lib/crm/format";
import { checkQuoteToken, parseSlug, siteOrigin } from "@/lib/crm/links";
import { QUOTE_OPEN, isExpired, type QuoteStatus } from "@/lib/crm/quote-shared";
import { markViewed } from "@/lib/crm/quotes";

export const dynamic = "force-dynamic";

/**
 * A client's quote, opened from the secret link we sent them. No sign-in:
 * the link is the key. Search engines are told to stay out, the page sends
 * no referrer to anyone, and no analytics load here (see site-chrome.tsx).
 */
export const metadata: Metadata = {
  title: "Your quote",
  robots: { index: false, follow: false, nocache: true },
  referrer: "no-referrer",
};

const phoneHref = `tel:${siteConfig.phone.replace(/[^+\d]/g, "")}`;

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-slate-100 text-slate-900">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-3 px-4 py-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <Image src="/images/logo.png" alt="" width={40} height={40} className="h-10 w-10 shrink-0 rounded-md object-contain" />
            <span className="truncate text-[16px] font-semibold text-slate-900">{siteConfig.name}</span>
          </div>
          <a href={phoneHref} className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-lg border border-slate-300 px-3 text-[14px] font-medium text-slate-800 hover:bg-slate-50">
            <Phone className="h-4 w-4" /> <span className="hidden sm:inline">{siteConfig.phoneDisplay}</span><span className="sm:hidden">Call</span>
          </a>
        </div>
      </header>
      <div className="mx-auto max-w-3xl px-4 py-6 sm:py-8">{children}</div>
      <footer className="mx-auto max-w-3xl px-4 pb-10 text-center text-[12.5px] text-slate-500">
        {siteConfig.name} · {siteConfig.phoneDisplay} · {siteConfig.email}
      </footer>
    </div>
  );
}

function Notice({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <Shell>
      <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center">
        <h1 className="text-xl font-semibold text-slate-900">{title}</h1>
        <p className="mt-2 text-[15px] text-slate-600">{children}</p>
        <a href={phoneHref} className="mt-4 inline-flex h-12 items-center gap-2 rounded-xl bg-blue-600 px-5 text-[16px] font-semibold text-white hover:bg-blue-700">
          <Phone className="h-4 w-4" /> Call {siteConfig.phoneDisplay}
        </a>
      </div>
    </Shell>
  );
}

export default async function PublicQuotePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const gone = <Notice title="This link is no longer valid">The quote may have been updated since this link was sent. Call us and we will send you a new one.</Notice>;

  const h = await headers();
  const ip = h.get("x-real-ip") || (h.get("x-forwarded-for") ?? "").split(",")[0].trim() || "unknown";
  if (!(await rateLimit("crm-quote-view", ip, 60, 600)).ok) {
    return <Notice title="Too many tries">Please wait a few minutes and open your link again, or call us.</Notice>;
  }
  const parsed = parseSlug(slug);
  const db = getDb();
  if (!parsed || !db) return gone;

  const q = await db.crmQuote.findUnique({
    where: { id: parsed.id },
    include: {
      customer: { select: { firstName: true, lastName: true, companyName: true, kind: true } },
      property: { select: { streetAddress: true, street2: true, city: true } },
      lines: { orderBy: { sort: "asc" } },
      attachments: { where: { clientVisible: true, contentType: { startsWith: "image/" } }, orderBy: { createdAt: "asc" }, take: 12, select: { id: true, url: true } },
    },
  });
  // One answer for every kind of bad link, so a guess learns nothing.
  if (!q || !checkQuoteToken(q.id, q.linkVersion, parsed.token)) return gone;

  const status = q.status as QuoteStatus;
  if (status === "draft") return <Notice title="This quote is being updated">We are making changes and will send you a fresh link shortly. Questions in the meantime? Give us a call.</Notice>;
  if (status === "archived") return <Notice title="This quote is no longer open">If you would still like the work done, call us and we will put a new quote together.</Notice>;

  // A signed-in staff member looking at the page is a preview, not the client opening it.
  const staff = await getCrmActor().catch(() => null);
  const who = clientName(q.customer);
  // Mail scanners and link-preview robots fetch the link before any person does. They do not count as "opened".
  const ua = h.get("user-agent") ?? "";
  const robot = !ua || /bot|crawl|spider|preview|scan|facebookexternalhit|whatsapp|slack|skype|safelinks|proofpoint|barracuda|mimecast|headless|curl|wget|python|okhttp|go-http/i.test(ua);
  if (!staff && !robot && status === "sent") {
    const first = await markViewed(db, q.id);
    if (first) {
      await notifyOwner({
        kind: "lead",
        subject: `Quote #${q.number} opened by ${who}`,
        text: `${who} just opened quote #${q.number} (${q.title}, ${money(q.totalCents)}). A good moment to call.\n\n${siteOrigin()}/admin/crm/quotes/${q.id}`,
        sms: `PVS: ${who} just opened quote #${q.number} (${money(q.totalCents)}).`,
      }).catch(() => {});
    }
  }

  const expired = isExpired(q.validUntil);
  const approved = status === "approved" || status === "converted";
  const waitingOnUs = status === "changes_requested";
  const canAct = QUOTE_OPEN.includes(status) && !expired && !waitingOnUs;

  return (
    <Shell>
      {staff && (
        <p className="mb-4 rounded-lg border border-amber-300 bg-amber-50 p-3 text-[13.5px] text-amber-900">
          Staff preview. You are signed in, so this does not count as the client opening the quote. Approving here would be recorded as a real approval.
        </p>
      )}

      <div className="mb-5">
        <p className="text-[13px] font-semibold uppercase tracking-wide text-slate-500">Quote #{q.number}{q.sentAt ? ` · ${day(q.sentAt)}` : ""}</p>
        <h1 className="mt-1 text-[26px] font-bold leading-tight text-slate-900 sm:text-[30px]">{q.title}</h1>
        <p className="mt-1 text-[15px] text-slate-600">
          For {who}
          {q.property && ` · ${oneLineAddress(q.property)}`}
        </p>
        {q.validUntil && !approved && (
          <p className={`mt-1 text-[14px] ${expired ? "font-medium text-rose-700" : "text-slate-500"}`}>
            {expired ? "This quote expired on " : "Good until "}
            {day(`${q.validUntil}T12:00:00Z`)}
          </p>
        )}
      </div>

      {approved && (
        <div className="mb-5 rounded-2xl border border-emerald-200 bg-emerald-50 p-4">
          <p className="text-[16px] font-semibold text-emerald-950">Approved{q.approvedName ? ` by ${q.approvedName}` : ""}{q.approvedAt ? ` on ${day(q.approvedAt)}` : ""}. Thank you!</p>
          <p className="mt-0.5 text-[14px] text-emerald-900">
            We will be in touch to book the work.
            {q.depositCents > 0 && ` Deposit to hold your spot: ${money(q.depositCents)}.`}
          </p>
        </div>
      )}
      {waitingOnUs && (
        <div className="mb-5 rounded-2xl border border-sky-200 bg-sky-50 p-4">
          <p className="text-[16px] font-semibold text-sky-950">We have your change request</p>
          <p className="mt-0.5 text-[14px] text-sky-900">We are updating the quote and will send you a new link. Here is the version you asked us to change.</p>
        </div>
      )}
      {expired && !approved && (
        <div className="mb-5 rounded-2xl border border-rose-200 bg-rose-50 p-4">
          <p className="text-[16px] font-semibold text-rose-950">This quote has expired</p>
          <p className="mt-0.5 text-[14px] text-rose-900">Prices may have changed. Call <a href={phoneHref} className="font-semibold underline">{siteConfig.phoneDisplay}</a> and we will refresh it for you.</p>
        </div>
      )}

      {q.message && <p className="mb-5 whitespace-pre-wrap rounded-2xl border border-slate-200 bg-white p-4 text-[15px] leading-relaxed text-slate-700">{q.message}</p>}

      {q.attachments.length > 0 && (
        <ul className="mb-5 grid grid-cols-2 gap-2 sm:grid-cols-3">
          {q.attachments.map((a) => (
            <li key={a.id} className="overflow-hidden rounded-xl border border-slate-200 bg-white">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={a.url} alt="Photo of the property" loading="lazy" referrerPolicy="no-referrer" className="aspect-[4/3] w-full object-cover" />
            </li>
          ))}
        </ul>
      )}

      <QuoteClient
        slug={slug}
        canAct={canAct}
        clientNameHint={who}
        phone={siteConfig.phoneDisplay}
        phoneHref={phoneHref}
        terms={{ discountKind: q.discountKind, discountValue: q.discountValue, depositKind: q.depositKind, depositValue: q.depositValue, selectedPackage: q.selectedPackage }}
        // Only what the client may see. Costs and internal notes are never sent to the browser.
        lines={q.lines.map((l) => ({ id: l.id, name: l.name, description: l.description, qtyHundredths: l.qtyHundredths, unitPriceCents: l.unitPriceCents, taxable: l.taxable, kind: l.kind, packageKey: l.packageKey, selected: l.selected }))}
      />

      {q.terms && (
        <section className="mt-6">
          <h2 className="text-[13px] font-semibold uppercase tracking-wide text-slate-500">Terms</h2>
          <p className="mt-1 whitespace-pre-wrap text-[13.5px] leading-relaxed text-slate-600">{q.terms}</p>
        </section>
      )}
    </Shell>
  );
}
