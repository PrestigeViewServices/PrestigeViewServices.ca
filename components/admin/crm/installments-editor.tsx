"use client";

import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { saveInstallmentsAction } from "@/app/admin/crm/invoice-actions";
import { adminBtn } from "@/components/admin/page-header";
import { money } from "@/lib/crm/format";
import { evenSplit, monthlyDates, parseMoney } from "@/lib/crm/invoice-shared";
import { centsToInput } from "@/lib/crm/quote-math";
import { isYmd } from "@/lib/crm/schedule-shared";
import { ActionForm, SubmitButton } from "./action-form";
import { btnGhost, hint, input, label } from "./styles";

type Row = { key: number; label: string; dueDate: string; amount: string; taxable: boolean };
let nextKey = 1;

/**
 * The payment schedule for a fixed-price job (a snow season, a big install):
 * what is due and when. Each row becomes its own draft invoice a few days
 * before its date. Rows already invoiced are shown above and are not edited here.
 */
export function InstallmentsEditor({ jobId, jobTitle, contractCents, today, initial }: { jobId: string; jobTitle: string; contractCents: number; today: string; initial: { label: string; dueDate: string; amountCents: number; taxable: boolean }[] }) {
  const [rows, setRows] = useState<Row[]>(() => initial.map((r) => ({ key: nextKey++, label: r.label, dueDate: r.dueDate, amount: centsToInput(r.amountCents), taxable: r.taxable })));
  const [parts, setParts] = useState("4");
  const [first, setFirst] = useState(today);
  const [total, setTotal] = useState(centsToInput(contractCents));
  const set = (key: number, patch: Partial<Row>) => setRows((p) => p.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const fill = () => {
    const n = Math.min(24, Math.max(1, Number(parts) || 0));
    const cents = parseMoney(total);
    if (!n || !cents || !isYmd(first)) return;
    const amounts = evenSplit(cents, n);
    const dates = monthlyDates(first, n);
    setRows(amounts.map((a, i) => ({ key: nextKey++, label: `${jobTitle}: payment ${i + 1} of ${n}`.slice(0, 80), dueDate: dates[i], amount: centsToInput(a), taxable: true })));
  };
  const sum = rows.reduce((a, r) => a + (parseMoney(r.amount) ?? 0), 0);
  const payload = JSON.stringify({ lines: rows.filter((r) => r.label.trim() || r.amount.trim()).map((r) => ({ label: r.label.trim(), dueDate: r.dueDate, amountCents: parseMoney(r.amount) ?? 0, taxable: r.taxable })) });
  return (
    <ActionForm action={saveInstallmentsAction}>
      <input type="hidden" name="jobId" value={jobId} />
      <input type="hidden" name="payload" value={payload} />
      <div className="rounded-md border border-white/[0.07] bg-white/[0.02] p-2.5">
        <p className="text-[12px] font-medium text-slate-300">Quick fill: equal monthly payments</p>
        <div className="mt-1.5 grid grid-cols-3 gap-2">
          <div>
            <label className={label} htmlFor="inst-total">Total before tax</label>
            <input id="inst-total" className={input} inputMode="decimal" value={total} onChange={(e) => setTotal(e.target.value)} />
          </div>
          <div>
            <label className={label} htmlFor="inst-parts">Payments</label>
            <input id="inst-parts" className={input} inputMode="numeric" value={parts} onChange={(e) => setParts(e.target.value.replace(/\D/g, ""))} />
          </div>
          <div>
            <label className={label} htmlFor="inst-first">First due</label>
            <input id="inst-first" type="date" className={input} value={first} onChange={(e) => setFirst(e.target.value)} />
          </div>
        </div>
        <button type="button" onClick={fill} className={`${adminBtn.secondary} mt-2`}>Fill the schedule</button>
      </div>

      <ul className="mt-3 space-y-2">
        {rows.map((r, i) => (
          <li key={r.key} className="rounded-md border border-white/[0.07] p-2.5">
            <div className="flex items-start gap-2">
              <div className="min-w-0 flex-1">
                <label className="sr-only" htmlFor={`inst-label-${r.key}`}>Instalment {i + 1} name</label>
                <input id={`inst-label-${r.key}`} className={input} placeholder="What this payment is for" value={r.label} onChange={(e) => set(r.key, { label: e.target.value })} maxLength={80} />
              </div>
              <button type="button" aria-label={`Remove instalment ${i + 1}`} onClick={() => setRows((p) => p.filter((x) => x.key !== r.key))} className={`${btnGhost} h-10 w-10 justify-center`}><Trash2 className="h-4 w-4" /></button>
            </div>
            <div className="mt-2 grid grid-cols-2 gap-2">
              <div>
                <label className="sr-only" htmlFor={`inst-date-${r.key}`}>Due date</label>
                <input id={`inst-date-${r.key}`} type="date" className={input} value={r.dueDate} onChange={(e) => set(r.key, { dueDate: e.target.value })} />
              </div>
              <div>
                <label className="sr-only" htmlFor={`inst-amount-${r.key}`}>Amount before tax</label>
                <input id={`inst-amount-${r.key}`} className={input} inputMode="decimal" placeholder="Amount before tax" value={r.amount} onChange={(e) => set(r.key, { amount: e.target.value })} />
              </div>
            </div>
            <label className="mt-2 flex items-center gap-2 text-[12.5px] text-slate-300">
              <input type="checkbox" checked={r.taxable} onChange={(e) => set(r.key, { taxable: e.target.checked })} className="h-4 w-4" /> Add HST
            </label>
          </li>
        ))}
      </ul>
      <div className="mt-2 flex items-center justify-between gap-2">
        <button type="button" onClick={() => setRows((p) => [...p, { key: nextKey++, label: "", dueDate: today, amount: "", taxable: true }])} className={btnGhost}><Plus className="h-3.5 w-3.5" /> Add a payment</button>
        <p className="text-[12.5px] tabular-nums text-slate-300">Scheduled: {money(sum)} before tax</p>
      </div>
      {contractCents > 0 && rows.length > 0 && sum !== contractCents && <p className="mt-1 text-[12px] text-amber-200">The job&apos;s price is {money(contractCents)} before tax. This schedule adds up to {money(sum)}.</p>}
      <SubmitButton className={`${adminBtn.primary} mt-3`}>Save schedule</SubmitButton>
      <p className={hint}>Saving replaces the payments not yet invoiced. Nothing is sent to the client: each one becomes a draft invoice for you to check and send.</p>
    </ActionForm>
  );
}
