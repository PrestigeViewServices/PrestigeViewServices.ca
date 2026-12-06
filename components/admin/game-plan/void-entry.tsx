"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { removePointEntry } from "@/app/admin/game-plan/actions";

/**
 * "Remove" on a ledger line. It asks why, then strikes the line out: the
 * entry stays on the record with who removed it and the reason.
 */
export function VoidEntry({ id }: { id: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();

  if (!open) {
    return <button type="button" onClick={() => setOpen(true)} className="text-[11px] text-slate-500 hover:text-red-300">remove</button>;
  }
  function submit(e: React.FormEvent) {
    e.preventDefault();
    const fd = new FormData();
    fd.set("id", id);
    fd.set("reason", reason);
    start(async () => {
      try {
        const r = await removePointEntry(fd);
        if (!r.ok) return setMsg(r.error);
        setOpen(false);
        router.refresh();
      } catch {
        setMsg("Didn't save. Try again.");
      }
    });
  }
  return (
    <form onSubmit={submit} className="flex shrink-0 flex-wrap items-center justify-end gap-1.5">
      <input
        id={`void-${id}`}
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        placeholder="Why? (kept on record)"
        maxLength={200}
        autoFocus
        className="h-8 w-44 rounded-md border border-white/10 bg-[#0A0E18] px-2 text-[12px] text-white"
      />
      <button disabled={pending || reason.trim().length < 3} className="h-8 rounded-sm border border-red-500/30 px-2 text-[12px] text-red-200 hover:bg-red-500/10 disabled:opacity-40">Remove</button>
      <button type="button" onClick={() => { setOpen(false); setMsg(null); }} className="h-8 px-1 text-[12px] text-slate-500 hover:text-slate-300">Cancel</button>
      {msg && <span className="w-full text-right text-[11px] text-red-300">{msg}</span>}
    </form>
  );
}
