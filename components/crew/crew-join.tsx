"use client";

import Image from "next/image";
import { useState } from "react";
import { useRouter } from "next/navigation";

/**
 * The page a sign-in link opens. One big button sets this phone up for the
 * person the link was made for. Nothing happens until it is pressed, so a
 * text-message preview that opens the link cannot use it up.
 */
export function CrewJoin({ token, firstName }: { token: string; firstName: string | null }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(firstName ? null : "This link was already used or has expired. Ask the office for a new one.");

  async function go() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/crew/join", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token }) });
      const data: { error?: string; hasPin?: boolean } = await res.json().catch(() => ({}));
      if (!res.ok) {
        setBusy(false);
        return setError(data.error ?? "That didn't work. Try again.");
      }
      // replace() so the link is not left in the phone's history.
      router.replace("/crew");
    } catch {
      setBusy(false);
      setError("No signal. Check your connection and try again.");
    }
  }

  return (
    <div className="flex min-h-[85vh] flex-col justify-center gap-8 py-10 text-center">
      <div className="flex flex-col items-center gap-3">
        <Image src="/images/logo.png" alt="Prestige View Services" width={220} height={90} priority className="h-auto w-[200px]" />
        <h1 className="font-display text-2xl font-bold tracking-tight">{firstName ? `Hi ${firstName}` : "Game Plan"}</h1>
        {firstName && <p className="text-sm leading-relaxed text-slate-400">Set this phone up as yours. You do this once. After this you only type your PIN.</p>}
      </div>
      {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
      {firstName ? (
        <button type="button" onClick={go} disabled={busy} className="h-16 rounded-full bg-primary text-lg font-semibold text-white disabled:opacity-40">
          {busy ? "Setting up..." : "Set up this phone"}
        </button>
      ) : (
        <a href="/crew" className="mx-auto flex h-14 items-center rounded-full border border-white/15 px-8 text-base font-semibold text-white">Go to sign-in</a>
      )}
      {firstName && <p className="text-xs text-slate-500">Not {firstName}? Don&apos;t press the button. Tell the office they sent you the wrong link.</p>}
    </div>
  );
}
