"use client";

import { useState } from "react";
import { AlertCircle, CheckCircle2, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { SERVICE_OPTIONS } from "@/lib/crm/quote-shared";
import { cn } from "@/lib/utils";

const EMPTY = { firstName: "", lastName: "", phone: "", email: "", streetAddress: "", city: "", postalCode: "", details: "", website: "" };

/**
 * The website's own request form. It files the request straight into the
 * CRM (shown instead of the Aurora form once Requests are run from the CRM).
 * `id` lets in-page "Get a quote" buttons scroll to it, same as before.
 */
export function CrmRequestForm({ id = "quote-form", className }: { id?: string; className?: string }) {
  const [v, setV] = useState(EMPTY);
  const [services, setServices] = useState<string[]>([]);
  const [smsOk, setSmsOk] = useState(false);
  const [state, setState] = useState<"idle" | "sending" | "done">("idle");
  const [error, setError] = useState<{ text: string; field: string } | null>(null);
  const set = (k: keyof typeof EMPTY) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setV((p) => ({ ...p, [k]: e.target.value }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (state === "sending") return;
    if (!v.phone.trim() && !v.email.trim()) return setError({ text: "Please leave a phone number or an email so we can reach you.", field: "phone" });
    setState("sending");
    setError(null);
    try {
      const res = await fetch("/api/crm/request", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...v, services, smsOk }) });
      const json = (await res.json().catch(() => ({}))) as { error?: string; field?: string };
      if (!res.ok) {
        setError({ text: json.error ?? "That did not go through. Please try again.", field: json.field ?? "" });
        setState("idle");
        return;
      }
      setState("done");
    } catch {
      setError({ text: "That did not go through. Check your connection and try again.", field: "" });
      setState("idle");
    }
  };

  if (state === "done") {
    return (
      <div id={id} className={cn("surface-card scroll-mt-28 p-8 text-center sm:p-10", className)}>
        <div className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-emerald-500/15 text-emerald-400">
          <CheckCircle2 className="h-7 w-7" />
        </div>
        <h2 className="mt-5 text-2xl font-bold sm:text-3xl">Request received</h2>
        <p className="mx-auto mt-2 max-w-md text-muted-foreground">Thanks, {v.firstName.trim() || "we have it"}. We will be in touch within one business day with your quote.</p>
      </div>
    );
  }

  const bad = (f: string) => (error?.field === f ? "border-rose-400/70" : "");
  return (
    <form id={id} onSubmit={submit} noValidate className={cn("surface-card scroll-mt-28 space-y-5 p-5 sm:p-8", className)}>
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <Label htmlFor={`${id}-first`}>First name</Label>
          <Input id={`${id}-first`} value={v.firstName} onChange={set("firstName")} required maxLength={60} autoComplete="given-name" className={cn("mt-1.5", bad("firstName"))} />
        </div>
        <div>
          <Label htmlFor={`${id}-last`}>Last name</Label>
          <Input id={`${id}-last`} value={v.lastName} onChange={set("lastName")} maxLength={60} autoComplete="family-name" className="mt-1.5" />
        </div>
        <div>
          <Label htmlFor={`${id}-phone`}>Phone</Label>
          <Input id={`${id}-phone`} type="tel" inputMode="tel" value={v.phone} onChange={set("phone")} maxLength={40} autoComplete="tel" className={cn("mt-1.5", bad("phone"))} />
        </div>
        <div>
          <Label htmlFor={`${id}-email`}>Email</Label>
          <Input id={`${id}-email`} type="email" inputMode="email" value={v.email} onChange={set("email")} maxLength={200} autoComplete="email" className={cn("mt-1.5", bad("email"))} />
        </div>
        <div className="sm:col-span-2">
          <Label htmlFor={`${id}-street`}>Property address</Label>
          <Input id={`${id}-street`} value={v.streetAddress} onChange={set("streetAddress")} maxLength={200} autoComplete="address-line1" placeholder="Street address" className="mt-1.5" />
        </div>
        <div>
          <Label htmlFor={`${id}-city`}>Town</Label>
          <Input id={`${id}-city`} value={v.city} onChange={set("city")} maxLength={80} autoComplete="address-level2" placeholder="Petawawa, Pembroke..." className="mt-1.5" />
        </div>
        <div>
          <Label htmlFor={`${id}-postal`}>Postal code</Label>
          <Input id={`${id}-postal`} value={v.postalCode} onChange={set("postalCode")} maxLength={20} autoComplete="postal-code" className="mt-1.5" />
        </div>
      </div>

      <fieldset>
        <legend className="text-sm font-medium">What can we help with?</legend>
        <div className="mt-2 grid gap-x-4 gap-y-1 sm:grid-cols-2">
          {SERVICE_OPTIONS.map((sv) => (
            <label key={sv} className="flex min-h-10 cursor-pointer items-center gap-2.5 text-sm text-foreground/90">
              <input
                type="checkbox"
                checked={services.includes(sv)}
                onChange={(e) => setServices((p) => (e.target.checked ? [...p, sv] : p.filter((x) => x !== sv)))}
                className="h-[18px] w-[18px] accent-blue-500"
              />
              {sv}
            </label>
          ))}
        </div>
      </fieldset>

      <div>
        <Label htmlFor={`${id}-details`}>Anything we should know?</Label>
        <Textarea id={`${id}-details`} value={v.details} onChange={set("details")} rows={4} maxLength={3000} placeholder="Lot size, timing, gates, pets..." className="mt-1.5" />
      </div>

      {/* Honeypot: hidden from people, tempting to robots. */}
      <div aria-hidden="true" className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
        <label>
          Website
          <input tabIndex={-1} autoComplete="off" value={v.website} onChange={set("website")} />
        </label>
      </div>

      <label className="flex cursor-pointer items-start gap-2.5 text-sm text-muted-foreground">
        <input type="checkbox" checked={smsOk} onChange={(e) => setSmsOk(e.target.checked)} className="mt-0.5 h-[18px] w-[18px] shrink-0 accent-blue-500" />
        <span>Text me about my quote and appointments. Message rates may apply. Reply STOP any time to opt out.</span>
      </label>

      {error && (
        <p role="alert" className="flex items-start gap-2 rounded-xl border border-rose-400/30 bg-rose-500/10 p-3 text-sm text-rose-200">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /> {error.text}
        </p>
      )}

      <Button type="submit" size="lg" className="w-full" disabled={state === "sending"}>
        {state === "sending" && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
        Request my free quote
      </Button>
      <p className="text-center text-xs text-muted-foreground">No obligation. We reply within one business day.</p>
    </form>
  );
}
