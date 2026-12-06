"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { setMemberPin } from "@/app/admin/game-plan/actions";

/**
 * Set or reset one person's PIN. Saving a PIN signs them out on every phone
 * at once, so a leaked PIN stops working the moment it is replaced.
 */
export function MemberPinForm({ memberId, hasPin }: { memberId: string; hasPin: boolean }) {
  const router = useRouter();
  const [pin, setPin] = useState("");
  const [msg, setMsg] = useState<{ text: string; bad: boolean } | null>(null);
  const [pending, start] = useTransition();

  function submit() {
    const fd = new FormData();
    fd.set("id", memberId);
    fd.set("pin", pin);
    setMsg(null);
    start(async () => {
      try {
        const r = await setMemberPin(fd);
        if (!r.ok) return setMsg({ text: r.error, bad: true });
        setMsg({ text: hasPin ? "PIN reset. They are signed out everywhere." : "PIN saved.", bad: false });
        setPin("");
        router.refresh();
      } catch {
        setMsg({ text: "Couldn't save the PIN. Try again.", bad: true });
      }
    });
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <input
        id={`pin-${memberId}`}
        value={pin}
        onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 6))}
        inputMode="numeric"
        autoComplete="off"
        placeholder={hasPin ? "New PIN" : "Set PIN"}
        className="h-9 w-24 rounded-md border border-white/10 bg-[#0A0E18] px-2 text-sm tracking-[0.2em] text-white"
      />
      <button type="button" disabled={pending || pin.length < 4} onClick={submit} className="h-9 rounded-sm bg-primary px-3 text-[13px] font-semibold text-white hover:bg-blue-500 disabled:opacity-40">
        {hasPin ? "Reset PIN" : "Save PIN"}
      </button>
      {msg && <span className={`text-[12px] ${msg.bad ? "text-red-300" : "text-slate-400"}`}>{msg.text}</span>}
    </div>
  );
}
