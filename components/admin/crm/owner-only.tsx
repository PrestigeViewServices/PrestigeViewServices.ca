import { ShieldAlert } from "lucide-react";

/** Shown to office sign-ins on owner-only CRM pages. */
export function OwnerOnly({ what }: { what: string }) {
  return (
    <div className="max-w-lg rounded-xl border border-white/[0.07] bg-[#0E1322] p-6">
      <ShieldAlert className="h-6 w-6 text-amber-300" />
      <h1 className="mt-3 text-[17px] font-semibold text-white">Owner sign-in needed</h1>
      <p className="mt-1.5 text-[13.5px] text-slate-400">{what} is limited to owner sign-ins. Ask an owner if you need this done.</p>
    </div>
  );
}
