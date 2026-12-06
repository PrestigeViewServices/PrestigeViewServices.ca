"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import QRCode from "qrcode";
import { createSignInLink, memberSecurity } from "@/app/admin/game-plan/actions";

const btn = "h-9 rounded-sm border border-white/[0.09] px-3 text-[13px] text-slate-300 hover:bg-white/[0.05] disabled:opacity-40";

/**
 * One person's sign-in controls: a one-time link that sets their phone up,
 * sign out everywhere, unlock after too many wrong PINs, and remove access.
 */
export function MemberSecurity({ memberId, firstName, hasPin, locked, active }: { memberId: string; firstName: string; hasPin: boolean; locked: boolean; active: boolean }) {
  const router = useRouter();
  const [msg, setMsg] = useState<{ text: string; bad: boolean } | null>(null);
  const [link, setLink] = useState<{ url: string; qr: string; expires: string } | null>(null);
  const [confirmRevoke, setConfirmRevoke] = useState(false);
  const [pending, start] = useTransition();

  function run(what: "sign_out" | "unlock" | "revoke", done: string) {
    setMsg(null);
    start(async () => {
      try {
        const r = await memberSecurity(memberId, what);
        if (!r.ok) return setMsg({ text: r.error, bad: true });
        setMsg({ text: done, bad: false });
        setConfirmRevoke(false);
        if (what === "revoke") setLink(null);
        router.refresh();
      } catch {
        setMsg({ text: "That didn't go through. Try again.", bad: true });
      }
    });
  }

  function makeLink() {
    setMsg(null);
    start(async () => {
      try {
        const r = await createSignInLink(memberId);
        if (!r.ok) return setMsg({ text: r.error, bad: true });
        const qr = await QRCode.toDataURL(r.url, { margin: 1, width: 220 });
        setLink({ url: r.url, qr, expires: new Date(r.expires).toLocaleDateString("en-CA", { month: "short", day: "numeric" }) });
      } catch {
        setMsg({ text: "Couldn't make the link. Try again.", bad: true });
      }
    });
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" disabled={pending || !active} onClick={makeLink} className={btn}>Phone sign-in link</button>
        <button type="button" disabled={pending || !hasPin} onClick={() => run("sign_out", `${firstName} is signed out on every phone.`)} className={btn}>Sign out everywhere</button>
        {locked && <button type="button" disabled={pending} onClick={() => run("unlock", "Unlocked.")} className={`${btn} border-amber-500/30 text-amber-200`}>Unlock</button>}
        {hasPin && !confirmRevoke && (
          <button type="button" disabled={pending} onClick={() => setConfirmRevoke(true)} className="h-9 px-2 text-[12px] text-slate-500 hover:text-red-300">Remove access</button>
        )}
        {confirmRevoke && (
          <span className="flex items-center gap-2 rounded-md border border-red-500/30 bg-red-500/[0.06] px-2 py-1 text-[12px] text-red-100">
            Lock {firstName} out now?
            <button type="button" disabled={pending} onClick={() => run("revoke", `${firstName} can no longer sign in.`)} className="rounded-sm bg-red-500/80 px-2 py-1 font-semibold text-white">Yes, remove</button>
            <button type="button" onClick={() => setConfirmRevoke(false)} className="text-slate-300">Cancel</button>
          </span>
        )}
      </div>
      {msg && <p className={`text-[12px] ${msg.bad ? "text-red-300" : "text-slate-400"}`}>{msg.text}</p>}
      {link && (
        <div className="flex flex-wrap items-start gap-4 rounded-lg border border-sky-500/30 bg-sky-500/[0.05] p-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={link.qr} alt="Sign-in link as a code to scan" width={132} height={132} className="rounded bg-white p-1" />
          <div className="min-w-0 flex-1 text-[12px] leading-relaxed text-slate-300">
            <p className="font-semibold text-white">Have {firstName} scan this with their own phone, or send them the link.</p>
            <p className="mt-1">It works once, until {link.expires}. It sets that phone up as {firstName}&apos;s; they still type their PIN. This is the only time it is shown: making a new one cancels this one.</p>
            <input id={`link-${memberId}`} readOnly value={link.url} onFocus={(e) => e.currentTarget.select()} className="mt-2 h-8 w-full rounded-md border border-white/10 bg-[#0A0E18] px-2 text-[11px] text-slate-200" />
            <button type="button" onClick={() => navigator.clipboard?.writeText(link.url).then(() => setMsg({ text: "Link copied.", bad: false }), () => null)} className="mt-2 h-8 rounded-sm border border-white/[0.09] px-2.5 text-[12px] text-slate-300 hover:bg-white/[0.05]">Copy link</button>
          </div>
        </div>
      )}
    </div>
  );
}
