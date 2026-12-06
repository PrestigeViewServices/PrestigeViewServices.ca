"use client";

import Image from "next/image";
import { useState } from "react";
import { useRouter } from "next/navigation";

/**
 * One step to get in: your personal PIN.
 *
 * A phone that has been set up for one person greets them by first name and
 * checks the PIN against that person only. "Not you?" forgets the phone.
 */
export function CrewLogin({ firstName, needsLink }: { firstName?: string | null; needsLink?: boolean }) {
  const router = useRouter();
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [welcome, setWelcome] = useState<string | null>(null);
  const blocked = !!needsLink && !firstName;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/crew/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ pin }),
      });
      const data: { error?: string; name?: string; crew?: string } = await res.json().catch(() => ({}));
      if (!res.ok) {
        setBusy(false);
        setPin("");
        return setError(data.error ?? "Something went wrong. Try again.");
      }
      setWelcome(`Hey ${data.name}. Loading ${data.crew}...`);
      router.refresh();
    } catch {
      setBusy(false);
      setError("No signal. Check your connection and try again.");
    }
  }

  async function notMe() {
    setBusy(true);
    await fetch("/api/crew/device", { method: "DELETE" }).catch(() => null);
    setBusy(false);
    setPin("");
    setError(null);
    router.refresh();
  }

  return (
    <div className="flex min-h-[85vh] flex-col justify-center gap-8 py-10">
      <div className="flex flex-col items-center gap-3 text-center">
        <Image src="/images/logo.png" alt="Prestige View Services" width={220} height={90} priority className="h-auto w-[200px]" />
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight">{firstName ? `Hi ${firstName}` : "Game Plan"}</h1>
          <p className="mt-1 text-sm text-slate-400">{firstName ? "Enter your PIN" : "Crew sign-in"}</p>
        </div>
      </div>

      {blocked ? (
        <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-5 text-center">
          <p className="text-base font-semibold text-white">This phone isn&apos;t set up yet</p>
          <p className="mt-2 text-sm leading-relaxed text-slate-400">Ask the office for your sign-in link and open it on this phone. It takes ten seconds and you only do it once.</p>
        </div>
      ) : (
        <form onSubmit={submit} className="flex flex-col gap-4">
          <label className="flex flex-col gap-2 text-sm font-medium text-slate-300">
            Your PIN
            <input
              id="crew-pin"
              type="password"
              inputMode="numeric"
              autoComplete="off"
              pattern="[0-9]*"
              maxLength={6}
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))}
              className="h-16 rounded-2xl border border-white/10 bg-white/[0.04] text-center text-3xl font-bold tracking-[0.4em] text-white outline-none focus:border-primary"
              autoFocus
            />
          </label>
          {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
          {welcome && <p className="text-sm text-emerald-300">{welcome}</p>}
          <button type="submit" disabled={busy || pin.length < 4} className="h-14 rounded-full bg-primary text-base font-semibold text-white disabled:opacity-40">
            {busy ? "Signing in..." : "Sign in"}
          </button>
          {firstName ? (
            <button type="button" onClick={notMe} disabled={busy} className="h-12 text-sm text-slate-400 underline-offset-4 hover:underline">
              Not {firstName}?
            </button>
          ) : (
            <p className="text-center text-xs text-slate-500">Your PIN is personal. Don&apos;t have one? Ask your supervisor.</p>
          )}
        </form>
      )}
    </div>
  );
}
