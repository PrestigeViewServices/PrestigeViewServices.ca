"use client";

import { useState } from "react";
import { AlertCircle, CreditCard, Loader2, Lock } from "lucide-react";

/**
 * "Pay by card" on the invoice page. Asks our server for a Stripe payment
 * page and sends the client there; the card is typed on Stripe, not here.
 */
export function PayButton({ slug, amount }: { slug: string; amount: string }) {
  const [busy, setBusy] = useState(false);
  const [saveCard, setSaveCard] = useState(false);
  const [error, setError] = useState("");
  const pay = async () => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/crm/pay", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ slug, saveCard }) });
      const json = (await res.json().catch(() => ({}))) as { url?: string; error?: string };
      if (res.ok && json.url) {
        window.location.assign(json.url);
        return;
      }
      setError(json.error ?? "That did not work. Please try again or call us.");
    } catch {
      setError("We could not reach the payment page. Check your connection and try again.");
    }
    setBusy(false);
  };
  return (
    <div>
      <button type="button" onClick={pay} disabled={busy} className="inline-flex h-14 w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-5 text-[17px] font-semibold text-white hover:bg-blue-700 disabled:opacity-70">
        {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <CreditCard className="h-5 w-5" />} Pay {amount} by card
      </button>
      <label className="mt-3 flex cursor-pointer items-start gap-2.5 text-[14px] text-slate-700">
        <input type="checkbox" checked={saveCard} onChange={(e) => setSaveCard(e.target.checked)} className="mt-0.5 h-5 w-5 shrink-0 rounded border-slate-400" />
        <span>Keep this card on file for future invoices. We only charge it for invoices we have sent you, and you can ask us to remove it any time.</span>
      </label>
      <p className="mt-2 flex items-center gap-1.5 text-[12.5px] text-slate-500"><Lock className="h-3.5 w-3.5" /> You pay on Stripe&apos;s secure page. We never see your card number.</p>
      {error && <p role="alert" className="mt-2 flex items-start gap-1.5 text-[14px] text-rose-700"><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /> {error}</p>}
    </div>
  );
}
