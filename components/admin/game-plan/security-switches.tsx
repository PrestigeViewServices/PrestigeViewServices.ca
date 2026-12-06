"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { setPrivatePhotos, setRequireLink, testPhotoStorage, type PhotoSwitchResult } from "@/app/admin/game-plan/actions";

const btn = "h-9 rounded-sm border border-white/[0.09] px-3 text-[13px] text-slate-300 hover:bg-white/[0.05] disabled:opacity-40";

/** The two owner-only safety switches for the crew app, each with what it does in plain words. */
export function SecuritySwitches({ owner, requireLink, privatePhotos, linkedPeople, people }: { owner: boolean; requireLink: boolean; privatePhotos: boolean; linkedPeople: number; people: number }) {
  const router = useRouter();
  const [msg, setMsg] = useState<{ text: string; bad: boolean } | null>(null);
  const [test, setTest] = useState<PhotoSwitchResult["test"] | null>(null);
  const [pending, start] = useTransition();

  const act = (fn: () => Promise<{ ok: boolean; error?: string; test?: PhotoSwitchResult["test"] }>, done: string) => {
    setMsg(null);
    start(async () => {
      try {
        const r = await fn();
        if (r.test) setTest(r.test);
        if (!r.ok) return setMsg({ text: r.error ?? "That didn't work.", bad: true });
        setMsg({ text: done, bad: false });
        router.refresh();
      } catch {
        setMsg({ text: "That didn't go through. Try again.", bad: true });
      }
    });
  };

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <div className="rounded-lg border border-white/[0.06] p-3">
        <div className="flex items-center justify-between gap-3">
          <p className="text-[13px] font-semibold text-white">New phones need a sign-in link</p>
          <span className={`rounded px-1.5 py-px text-[11px] font-semibold ${requireLink ? "bg-emerald-400/15 text-emerald-200" : "bg-amber-400/15 text-amber-200"}`}>{requireLink ? "ON" : "OFF"}</span>
        </div>
        <p className="mt-1 text-[12px] leading-relaxed text-slate-400">
          Off: any phone can sign in with a PIN alone, limited to a few wrong tries. On: a phone has to be set up once with a person&apos;s link before their PIN works on it, so a guessed PIN is useless from a stranger&apos;s phone.
          {" "}{linkedPeople} of {people} people have set a phone up with a link.
        </p>
        {owner ? (
          <button type="button" disabled={pending} onClick={() => act(() => setRequireLink(!requireLink), requireLink ? "Switched off." : "Switched on.")} className={`${btn} mt-2`}>{requireLink ? "Switch off" : "Switch on"}</button>
        ) : <p className="mt-2 text-[12px] text-slate-500">Only an owner sign-in can change this.</p>}
      </div>

      <div className="rounded-lg border border-white/[0.06] p-3">
        <div className="flex items-center justify-between gap-3">
          <p className="text-[13px] font-semibold text-white">Private crew photos</p>
          <span className={`rounded px-1.5 py-px text-[11px] font-semibold ${privatePhotos ? "bg-emerald-400/15 text-emerald-200" : "bg-amber-400/15 text-amber-200"}`}>{privatePhotos ? "ON" : "OFF"}</span>
        </div>
        <p className="mt-1 text-[12px] leading-relaxed text-slate-400">
          Off: a job photo has a web address anyone holding it can open. On: new photos are stored privately and only open for signed-in staff and the crew that took them. Photos taken before the switch stay as they are. Location data is stripped from every photo either way.
        </p>
        {owner ? (
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" disabled={pending} onClick={() => act(testPhotoStorage, "Storage test passed.")} className={btn}>Test storage</button>
            <button type="button" disabled={pending} onClick={() => act(() => setPrivatePhotos(!privatePhotos), privatePhotos ? "Switched off." : "Test passed. Switched on.")} className={btn}>{privatePhotos ? "Switch off" : "Test, then switch on"}</button>
          </div>
        ) : <p className="mt-2 text-[12px] text-slate-500">Only an owner sign-in can change this.</p>}
        {test && (
          <ul className="mt-2 space-y-0.5 text-[12px]">
            {test.steps.map((s) => (
              <li key={s.label} className={s.ok ? "text-emerald-300" : "text-red-300"}>{s.ok ? "Pass" : "FAIL"}: {s.label}{!s.ok && s.detail ? ` (${s.detail})` : ""}</li>
            ))}
          </ul>
        )}
      </div>
      {msg && <p className={`text-[12px] lg:col-span-2 ${msg.bad ? "text-red-300" : "text-slate-400"}`}>{msg.text}</p>}
    </div>
  );
}
