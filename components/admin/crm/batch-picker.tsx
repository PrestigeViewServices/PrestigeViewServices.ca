"use client";

import { useState } from "react";
import Link from "next/link";
import { batchInvoiceAction } from "@/app/admin/crm/invoice-actions";
import { adminBtn } from "@/components/admin/page-header";
import { money } from "@/lib/crm/format";
import { ActionForm, SubmitButton } from "./action-form";

export type BatchRow = { customerId: string; name: string; visits: number; subtotalCents: number; firstDate: string; lastDate: string };

/** Tick the clients to invoice. One draft invoice is made per client, covering all their finished, uninvoiced visits. */
export function BatchPicker({ rows }: { rows: BatchRow[] }) {
  const [picked, setPicked] = useState<string[]>(() => rows.map((r) => r.customerId));
  const all = picked.length === rows.length;
  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  const total = rows.filter((r) => picked.includes(r.customerId)).reduce((a, r) => a + r.subtotalCents, 0);
  return (
    <ActionForm action={batchInvoiceAction} confirm={`Make ${picked.length} draft invoice${picked.length === 1 ? "" : "s"}? Nothing is sent to clients yet.`}>
      {picked.map((id) => <input key={id} type="hidden" name="customerId" value={id} />)}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.06] pb-3">
        <label className="flex min-h-10 cursor-pointer items-center gap-2.5 text-[13.5px] text-slate-200">
          <input type="checkbox" checked={all} onChange={() => setPicked(all ? [] : rows.map((r) => r.customerId))} className="h-5 w-5" /> {all ? "Untick all" : "Tick all"}
        </label>
        <p className="text-[13px] tabular-nums text-slate-300">{picked.length} client{picked.length === 1 ? "" : "s"} · {money(total)} before tax</p>
      </div>
      <ul className="divide-y divide-white/[0.05]">
        {rows.map((r) => (
          <li key={r.customerId} className="flex items-center gap-3 py-2.5">
            <input type="checkbox" aria-label={`Invoice ${r.name}`} checked={picked.includes(r.customerId)} onChange={() => toggle(r.customerId)} className="h-5 w-5 shrink-0" />
            <div className="min-w-0 flex-1">
              <Link href={`/admin/crm/clients/${r.customerId}`} className="block truncate text-[14px] font-medium text-white hover:text-primary">{r.name}</Link>
              <p className="text-[12px] text-slate-500">{r.visits} visit{r.visits === 1 ? "" : "s"} · {r.firstDate === r.lastDate ? r.firstDate : `${r.firstDate} to ${r.lastDate}`}</p>
            </div>
            <p className="shrink-0 text-[14px] font-semibold tabular-nums text-white">{money(r.subtotalCents)}</p>
          </li>
        ))}
      </ul>
      <SubmitButton className={`${adminBtn.primary} mt-3`}>Make {picked.length} draft invoice{picked.length === 1 ? "" : "s"}</SubmitButton>
    </ActionForm>
  );
}
