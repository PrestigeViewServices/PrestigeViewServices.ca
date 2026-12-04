"use client";

import { useState } from "react";
import { saveInvoiceAction } from "@/app/admin/crm/invoice-actions";
import { adminBtn } from "@/components/admin/page-header";
import { ActionForm, SubmitButton } from "./action-form";
import { LinesEditor, rowsToLines, toLineRows, type LineChoice } from "./lines-editor";
import { hint, input, label, textarea } from "./styles";

export type EditorInvoice = {
  title: string;
  issueDate: string;
  dueDate: string;
  message: string;
  terms: string;
  lines: { name: string; description: string | null; qtyHundredths: number; unitPriceCents: number; taxable: boolean }[];
};

/** A draft invoice. Once it is sent this editor is no longer shown: a sent invoice is locked. */
export function InvoiceEditor({ invoiceId, initial, catalog, deposit }: { invoiceId: string; initial: EditorInvoice; catalog: LineChoice[]; deposit: boolean }) {
  const [v, setV] = useState({ title: initial.title, issueDate: initial.issueDate, dueDate: initial.dueDate, message: initial.message, terms: initial.terms });
  const [rows, setRows] = useState(() => toLineRows(initial.lines.map((l) => ({ ...l, unitCostCents: 0 }))));
  const up = (patch: Partial<typeof v>) => setV((p) => ({ ...p, ...patch }));
  const payload = JSON.stringify({ invoice: v, lines: rowsToLines(rows).map((l) => ({ name: l.name, description: l.description, qtyHundredths: l.qtyHundredths, unitPriceCents: l.unitPriceCents, taxable: l.taxable })) });
  return (
    <ActionForm action={saveInvoiceAction}>
      <input type="hidden" name="id" value={invoiceId} />
      <input type="hidden" name="payload" value={payload} />
      <div className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-[1fr_160px_160px]">
          <div>
            <label className={label} htmlFor="inv-title">Title the client sees</label>
            <input id="inv-title" className={input} value={v.title} onChange={(e) => up({ title: e.target.value })} maxLength={160} />
          </div>
          <div>
            <label className={label} htmlFor="inv-issue">Invoice date</label>
            <input id="inv-issue" type="date" className={input} value={v.issueDate} onChange={(e) => up({ issueDate: e.target.value })} />
          </div>
          <div>
            <label className={label} htmlFor="inv-due">Due date</label>
            <input id="inv-due" type="date" className={input} value={v.dueDate} onChange={(e) => up({ dueDate: e.target.value })} />
          </div>
        </div>
        <div>
          <p className="mb-2 text-[13px] font-semibold text-white">Lines</p>
          <LinesEditor rows={rows} onChange={setRows} catalog={deposit ? [] : catalog} showCost={false} />
          {deposit ? <p className={hint}>A deposit is not taxed here. HST is charged on the final invoice, and the deposit comes off it as credit.</p> : <p className={hint}>A negative price makes a discount line.</p>}
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className={label} htmlFor="inv-message">Note to the client (optional)</label>
            <textarea id="inv-message" className={textarea} rows={3} value={v.message} onChange={(e) => up({ message: e.target.value })} maxLength={2000} />
          </div>
          <div>
            <label className={label} htmlFor="inv-terms">Terms (optional)</label>
            <textarea id="inv-terms" className={textarea} rows={3} value={v.terms} onChange={(e) => up({ terms: e.target.value })} maxLength={2000} />
          </div>
        </div>
        <SubmitButton className={adminBtn.primary}>Save draft</SubmitButton>
      </div>
    </ActionForm>
  );
}
