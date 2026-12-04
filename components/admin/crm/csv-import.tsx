"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, FileSpreadsheet, Loader2, TriangleAlert } from "lucide-react";
import { adminBtn } from "@/components/admin/page-header";

type Result = {
  dryRun: boolean;
  rowCount: number;
  clientsNew: number;
  clientsMatched: number;
  propertiesNew: number;
  errors: { row: number; message: string }[];
  ignoredColumns: string[];
  recognisedColumns: string[];
};

/**
 * Two-step CSV import: choose a file, read a preview of what will happen,
 * then confirm. Nothing is saved until "Import" is pressed.
 */
export function CsvImport() {
  const router = useRouter();
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<Result | null>(null);
  const [done, setDone] = useState<Result | null>(null);
  const [error, setError] = useState("");

  const send = async (dry: boolean) => {
    if (!file) return;
    setBusy(true);
    setError("");
    try {
      const fd = new FormData();
      fd.set("file", file);
      const res = await fetch(`/api/admin/crm/clients/import${dry ? "?dry=1" : ""}`, { method: "POST", body: fd });
      const json = (await res.json().catch(() => ({}))) as Result & { error?: string };
      if (!res.ok) setError(json.error ?? "The import did not go through.");
      else if (dry) setPreview(json);
      else {
        setDone(json);
        setPreview(null);
        setFile(null);
        router.refresh();
      }
    } catch {
      setError("Could not reach the server. Check the connection and try again.");
    }
    setBusy(false);
  };

  return (
    <div className="space-y-4">
      <label className="flex cursor-pointer flex-col items-center gap-2 rounded-xl border border-dashed border-white/15 bg-white/[0.015] p-6 text-center hover:bg-white/[0.03]">
        <FileSpreadsheet className="h-7 w-7 text-slate-500" />
        <span className="text-[14px] text-slate-200">{file ? file.name : "Choose a CSV file"}</span>
        <span className="text-[12px] text-slate-500">A Jobber client export, this app's own export, or any sheet with name, phone, email and address columns.</span>
        <input
          type="file"
          accept=".csv,text/csv"
          className="sr-only"
          onChange={(e) => {
            setFile(e.target.files?.[0] ?? null);
            setPreview(null);
            setDone(null);
            setError("");
          }}
        />
      </label>

      {file && !preview && (
        <button type="button" disabled={busy} onClick={() => send(true)} className={adminBtn.primary}>
          {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Check the file
        </button>
      )}

      {error && (
        <p className="flex items-start gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-[13px] text-rose-100">
          <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" /> {error}
        </p>
      )}

      {(preview || done) && <Summary r={(preview ?? done)!} />}

      {preview && (
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={busy || preview.clientsNew + preview.propertiesNew + preview.clientsMatched === 0} onClick={() => send(false)} className={adminBtn.primary}>
            {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Import {preview.clientsNew} new {preview.clientsNew === 1 ? "client" : "clients"}
          </button>
          <button type="button" disabled={busy} onClick={() => { setPreview(null); setFile(null); }} className={adminBtn.secondary}>
            Cancel
          </button>
        </div>
      )}
    </div>
  );
}

function Summary({ r }: { r: Result }) {
  return (
    <div className="rounded-xl border border-white/[0.07] bg-[#0E1322] p-4">
      <p className="flex items-center gap-2 text-[14px] font-semibold text-white">
        {!r.dryRun && <CheckCircle2 className="h-4 w-4 text-emerald-400" />}
        {r.dryRun ? "Here is what will happen" : "Import finished"}
      </p>
      <dl className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          ["Rows read", r.rowCount],
          [r.dryRun ? "New clients" : "Clients added", r.clientsNew],
          ["Already on file", r.clientsMatched],
          [r.dryRun ? "New properties" : "Properties added", r.propertiesNew],
        ].map(([k, v]) => (
          <div key={String(k)}>
            <dt className="text-[11px] uppercase tracking-wide text-slate-500">{k}</dt>
            <dd className="text-[20px] font-semibold tabular-nums text-white">{v}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-3 text-[12.5px] text-slate-400">
        Clients already on file are never overwritten: the import only fills in blanks, adds tags and adds properties it has not seen.
      </p>
      {r.ignoredColumns.length > 0 && (
        <p className="mt-2 text-[12.5px] text-slate-500">Columns not used: {r.ignoredColumns.join(", ")}</p>
      )}
      {r.errors.length > 0 && (
        <div className="mt-3 rounded-lg border border-amber-400/25 bg-amber-400/[0.06] p-3">
          <p className="text-[12.5px] font-medium text-amber-100">Rows that need a look ({r.errors.length})</p>
          <ul className="mt-1.5 max-h-48 space-y-1 overflow-y-auto text-[12.5px] text-amber-100/80">
            {r.errors.map((e, i) => (
              <li key={i}>Row {e.row}: {e.message}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
