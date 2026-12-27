"use client";

import * as React from "react";
import { Button } from "@/components/ui2";

/** The list built on the house, with a button to copy it into the request form's message box. */
export function CopyList({ lines }: { lines: string[] }) {
  const [copied, setCopied] = React.useState(false);
  if (lines.length === 0) return null;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      setCopied(false);
    }
  };
  return (
    <div className="pvs-card p-5">
      <h2 className="text-lg font-bold text-pvs-text-strong">Your list</h2>
      <ul className="mt-2 list-inside list-disc text-pvs-text-body">
        {lines.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
      <p className="mt-3 text-sm text-pvs-text-muted">Copy it and paste it into the message box of the form, so we quote exactly this.</p>
      <Button type="button" variant="secondary" onClick={copy} className="mt-3">
        {copied ? "Copied" : "Copy my list"}
      </Button>
      <span role="status" className="sr-only">
        {copied ? "List copied" : ""}
      </span>
    </div>
  );
}
