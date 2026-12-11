"use client";

import { Printer } from "lucide-react";

/** Opens the browser's print dialog for the dispatch sheet. Not shown on the printed page itself. */
export function PrintButton({ label = "Print" }: { label?: string }) {
  return (
    <button
      type="button"
      onClick={() => window.print()}
      className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-sm bg-primary px-4 text-[14px] font-semibold text-white transition-colors hover:bg-blue-500 print:hidden"
    >
      <Printer className="h-4 w-4" />
      {label}
    </button>
  );
}
