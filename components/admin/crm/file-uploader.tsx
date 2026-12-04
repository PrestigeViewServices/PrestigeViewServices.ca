"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Paperclip } from "lucide-react";
import { shrinkImage } from "@/components/crew/photo-utils";

/**
 * Uploads photos and documents to a client (optionally to one property).
 * Photos are downsized in the browser first so a phone on weak signal can
 * still send them, then the page refreshes to show the new files.
 */
export function FileUploader({
  customerId,
  propertyId,
  quoteId,
  label = "Add photos or files",
  imagesOnly = false,
}: {
  customerId: string;
  propertyId?: string;
  quoteId?: string;
  label?: string;
  imagesOnly?: boolean;
}) {
  const router = useRouter();
  const ref = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const onPick = async (files: FileList | null) => {
    if (!files?.length) return;
    setBusy(true);
    setMsg(null);
    let sent = 0;
    let problem = "";
    for (const original of Array.from(files).slice(0, 10)) {
      try {
        const file = await shrinkImage(original);
        if (file.size > 4_000_000) {
          problem = `${original.name} is over 4 MB.`;
          continue;
        }
        const fd = new FormData();
        fd.set("customerId", customerId);
        if (propertyId) fd.set("propertyId", propertyId);
        if (quoteId) fd.set("quoteId", quoteId);
        fd.set("file", file);
        const res = await fetch("/api/admin/crm/attachments", { method: "POST", body: fd });
        const json = (await res.json().catch(() => ({}))) as { error?: string };
        if (!res.ok) problem = json.error ?? "Upload failed.";
        else sent++;
      } catch {
        problem = "Upload failed. Check the connection and try again.";
      }
    }
    setBusy(false);
    if (ref.current) ref.current.value = "";
    setMsg(problem ? { ok: false, text: sent ? `${sent} uploaded. ${problem}` : problem } : { ok: true, text: `${sent} uploaded.` });
    if (sent) router.refresh();
  };

  return (
    <div>
      <label className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-sm border border-white/[0.09] bg-white/[0.02] px-3 text-[13px] font-medium text-slate-300 hover:bg-white/[0.06] hover:text-white">
        {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Paperclip className="h-3.5 w-3.5" />}
        {busy ? "Uploading..." : label}
        <input
          ref={ref}
          type="file"
          multiple
          disabled={busy}
          accept={imagesOnly ? "image/*" : "image/*,application/pdf"}
          className="sr-only"
          onChange={(e) => onPick(e.target.files)}
        />
      </label>
      {msg && <p className={`mt-1.5 text-[12px] ${msg.ok ? "text-emerald-300" : "text-rose-300"}`}>{msg.text}</p>}
    </div>
  );
}
