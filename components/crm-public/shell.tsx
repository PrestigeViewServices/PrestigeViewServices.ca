import Image from "next/image";
import { Phone } from "lucide-react";
import { siteConfig } from "@/lib/site";

/**
 * The plain page frame for anything a client opens from a secret link
 * (quote, visit summary; invoices and the client hub later). No marketing
 * chrome and no analytics: see isPrivateLinkPath in site-chrome.tsx.
 */
export const publicPhoneHref = `tel:${siteConfig.phone.replace(/[^+\d]/g, "")}`;

export function PublicShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-slate-100 text-slate-900">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-3 px-4 py-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <Image src="/images/logo.png" alt="" width={40} height={40} className="h-10 w-10 shrink-0 rounded-md object-contain" />
            <span className="truncate text-[16px] font-semibold text-slate-900">{siteConfig.name}</span>
          </div>
          <a href={publicPhoneHref} className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-lg border border-slate-300 px-3 text-[14px] font-medium text-slate-800 hover:bg-slate-50">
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

export function PublicNotice({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <PublicShell>
      <div className="rounded-2xl border border-slate-200 bg-white p-6 text-center">
        <h1 className="text-xl font-semibold text-slate-900">{title}</h1>
        <p className="mt-2 text-[15px] text-slate-600">{children}</p>
        <a href={publicPhoneHref} className="mt-4 inline-flex h-12 items-center gap-2 rounded-xl bg-blue-600 px-5 text-[16px] font-semibold text-white hover:bg-blue-700">
          <Phone className="h-4 w-4" /> Call {siteConfig.phoneDisplay}
        </a>
      </div>
    </PublicShell>
  );
}
