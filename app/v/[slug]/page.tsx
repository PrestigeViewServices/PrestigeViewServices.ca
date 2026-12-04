import type { Metadata } from "next";
import { headers } from "next/headers";
import { CheckCircle2 } from "lucide-react";
import { PublicNotice, PublicShell, publicPhoneHref } from "@/components/crm-public/shell";
import { getDb } from "@/lib/db";
import { rateLimit } from "@/lib/rate-limit";
import { siteConfig } from "@/lib/site";
import { day, oneLineAddress } from "@/lib/crm/format";
import { checkVisitToken, parseSlug } from "@/lib/crm/links";

export const dynamic = "force-dynamic";

/**
 * "Your visit is done": what was done and the crew's photos, opened from the
 * secret link in the job-complete message. No sign-in: the link is the key.
 * No prices, no staff notes, no analytics, and search engines stay out.
 */
export const metadata: Metadata = {
  title: "Your visit",
  robots: { index: false, follow: false, nocache: true },
  referrer: "no-referrer",
};

/** Only photos from our own Cloudinary uploads are shown. */
const safePhoto = (url: string) => /^https:\/\/res\.cloudinary\.com\/[^\s"'<>]+$/.test(url);

export default async function PublicVisitPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const gone = <PublicNotice title="This link is no longer valid">It may have been replaced by a newer one. Call us and we will send it again.</PublicNotice>;

  const h = await headers();
  const ip = h.get("x-real-ip") || (h.get("x-forwarded-for") ?? "").split(",")[0].trim() || "unknown";
  if (!(await rateLimit("crm-visit-view", ip, 60, 600)).ok) {
    return <PublicNotice title="Too many tries">Please wait a few minutes and open your link again, or call us.</PublicNotice>;
  }
  const parsed = parseSlug(slug);
  const db = getDb();
  if (!parsed || !db) return gone;
  const v = await db.crmVisit.findUnique({
    where: { id: parsed.id },
    select: {
      id: true,
      linkVersion: true,
      status: true,
      title: true,
      date: true,
      completedAt: true,
      photoUrls: true,
      checklist: true,
      customer: { select: { firstName: true } },
      property: { select: { streetAddress: true, street2: true, city: true } },
    },
  });
  // One answer for every kind of bad link, so a guess learns nothing.
  if (!v || !checkVisitToken(v.id, v.linkVersion, parsed.token)) return gone;
  if (v.status !== "completed") {
    return <PublicNotice title="This visit is not finished yet">We will send you a note when the work is done. Questions in the meantime? Give us a call.</PublicNotice>;
  }

  const photos = v.photoUrls.filter(safePhoto).slice(0, 24);
  const done = (Array.isArray(v.checklist) ? v.checklist : [])
    .filter((c): c is { label: string; done: boolean } => !!c && typeof c === "object" && typeof (c as { label?: unknown }).label === "string" && (c as { done?: unknown }).done === true)
    .map((c) => c.label)
    .slice(0, 30);

  return (
    <PublicShell>
      <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4">
        <p className="flex items-center gap-2 text-[17px] font-semibold text-emerald-950"><CheckCircle2 className="h-5 w-5 shrink-0" /> All done{v.completedAt ? ` on ${day(v.completedAt)}` : ""}</p>
        <p className="mt-0.5 text-[14.5px] text-emerald-900">Thanks, {v.customer.firstName}. Here is a summary of your visit.</p>
      </div>

      <div className="mt-5">
        <h1 className="text-[24px] font-bold leading-tight text-slate-900 sm:text-[28px]">{v.title}</h1>
        {v.property && <p className="mt-1 text-[15px] text-slate-600">{oneLineAddress(v.property)}</p>}
      </div>

      {done.length > 0 && (
        <section className="mt-5 rounded-2xl border border-slate-200 bg-white p-4">
          <h2 className="text-[13px] font-semibold uppercase tracking-wide text-slate-500">What we did</h2>
          <ul className="mt-2 space-y-1.5">
            {done.map((label, i) => (
              <li key={i} className="flex items-start gap-2 text-[15px] text-slate-800"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" /> {label}</li>
            ))}
          </ul>
        </section>
      )}

      {photos.length > 0 ? (
        <section className="mt-5">
          <h2 className="text-[13px] font-semibold uppercase tracking-wide text-slate-500">Photos from the crew</h2>
          <ul className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
            {photos.map((url, i) => (
              <li key={i} className="overflow-hidden rounded-xl border border-slate-200 bg-white">
                <a href={url} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={url} alt={`Photo ${i + 1} of the finished work`} loading="lazy" referrerPolicy="no-referrer" className="aspect-[4/3] w-full object-cover" />
                </a>
              </li>
            ))}
          </ul>
        </section>
      ) : (
        <p className="mt-5 rounded-2xl border border-slate-200 bg-white p-4 text-[14.5px] text-slate-600">No photos were taken on this visit.</p>
      )}

      <div className="mt-6 rounded-2xl border border-slate-200 bg-white p-4 text-center">
        <p className="text-[15px] text-slate-700">Something not right, or want more work done?</p>
        <a href={publicPhoneHref} className="mt-3 inline-flex h-12 items-center rounded-xl bg-blue-600 px-5 text-[16px] font-semibold text-white hover:bg-blue-700">Call {siteConfig.phoneDisplay}</a>
      </div>
    </PublicShell>
  );
}
