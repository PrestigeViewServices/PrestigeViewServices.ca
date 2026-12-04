"use client";

import { useState } from "react";
import { Check, Copy } from "lucide-react";

/** A read-only link with a copy button. Falls back to selecting the text when the clipboard is blocked. */
export function CopyLink({ url, label = "Client link" }: { url: string; label?: string }) {
  const [done, setDone] = useState(false);
  const copy = async (el: HTMLInputElement | null) => {
    try {
      await navigator.clipboard.writeText(url);
      setDone(true);
      setTimeout(() => setDone(false), 2000);
    } catch {
      el?.select();
    }
  };
  return (
    <div>
      <p className="mb-1 text-[12px] font-medium text-slate-400">{label}</p>
      <div className="flex gap-2">
        <input id="crm-copy-link" readOnly value={url} onFocus={(e) => e.currentTarget.select()} aria-label={label} className="h-9 min-w-0 flex-1 rounded-md border border-white/[0.09] bg-[#0A0E18] px-2.5 text-[12px] text-slate-300" />
        <button
          type="button"
          onClick={(e) => copy(e.currentTarget.previousElementSibling as HTMLInputElement)}
          className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-sm border border-white/[0.09] bg-white/[0.02] px-3 text-[13px] font-medium text-slate-300 hover:bg-white/[0.06] hover:text-white"
        >
          {done ? <Check className="h-3.5 w-3.5 text-emerald-300" /> : <Copy className="h-3.5 w-3.5" />}
          {done ? "Copied" : "Copy"}
        </button>
      </div>
    </div>
  );
}
