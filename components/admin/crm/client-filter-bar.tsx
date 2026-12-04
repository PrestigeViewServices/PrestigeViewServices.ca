"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Loader2, Search, SlidersHorizontal, X } from "lucide-react";
import { input } from "./styles";

type Option = { value: string; label: string };

/**
 * Search box and filters for the client list. Every change rewrites the URL
 * (so a filtered list can be bookmarked, shared or saved as a view) and the
 * server re-renders the list. Typing waits 300 ms before searching.
 */
export function ClientFilterBar({
  towns,
  tags,
  sources,
  activeCount,
}: {
  towns: string[];
  tags: string[];
  sources: string[];
  activeCount: number;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [pending, start] = useTransition();
  const [q, setQ] = useState(params.get("q") ?? "");
  const [open, setOpen] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Keep the box in step when a saved view or the back button changes the URL.
  const urlQ = params.get("q") ?? "";
  useEffect(() => setQ(urlQ), [urlQ]);

  const push = (key: string, value: string) => {
    const next = new URLSearchParams(params.toString());
    if (value) next.set(key, value);
    else next.delete(key);
    next.delete("page");
    start(() => router.replace(`${pathname}${next.toString() ? `?${next}` : ""}`, { scroll: false }));
  };

  const onType = (v: string) => {
    setQ(v);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => push("q", v.trim()), 300);
  };

  const sel = (key: string, label: string, options: Option[], fallback = "") => (
    <label className="block">
      <span className="mb-1 block text-[11px] font-medium uppercase tracking-wide text-slate-500">{label}</span>
      <select value={params.get(key) ?? fallback} onChange={(e) => push(key, e.target.value === fallback ? "" : e.target.value)} className={input}>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
  const list = (values: string[], any: string): Option[] => [{ value: "", label: any }, ...values.map((v) => ({ value: v, label: v }))];

  return (
    <div className="space-y-3">
      <div className="flex gap-2">
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
          <input
            type="search"
            value={q}
            onChange={(e) => onType(e.target.value)}
            placeholder="Search name, phone, email, address, tag"
            aria-label="Search clients"
            className={`${input} pl-9 pr-9`}
            autoComplete="off"
          />
          {pending ? (
            <Loader2 className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-slate-500" />
          ) : q ? (
            <button type="button" aria-label="Clear search" onClick={() => onType("")} className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-slate-500 hover:text-white">
              <X className="h-4 w-4" />
            </button>
          ) : null}
        </div>
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-md border border-white/[0.09] px-3 text-[13px] font-medium text-slate-200 hover:bg-white/[0.06]"
        >
          <SlidersHorizontal className="h-4 w-4" />
          Filters
          {activeCount > 0 && <span className="rounded-full bg-primary px-1.5 text-[11px] font-semibold text-white">{activeCount}</span>}
        </button>
      </div>

      {open && (
        <div className="grid grid-cols-2 gap-3 rounded-xl border border-white/[0.07] bg-[#0E1322] p-3 sm:grid-cols-4">
          {sel("status", "Status", [
            { value: "current", label: "Leads and active" },
            { value: "active", label: "Active" },
            { value: "lead", label: "Leads" },
            { value: "archived", label: "Archived" },
            { value: "all", label: "Everyone" },
          ], "current")}
          {sel("kind", "Type", [
            { value: "", label: "Any type" },
            { value: "residential", label: "Residential" },
            { value: "commercial", label: "Commercial" },
          ])}
          {sel("city", "Town", list(towns, "Any town"))}
          {sel("tag", "Tag", list(tags, "Any tag"))}
          {sel("source", "Lead source", list(sources, "Any source"))}
          {sel("consent", "Text consent", [
            { value: "", label: "Any" },
            { value: "granted", label: "Can text" },
            { value: "unknown", label: "Not asked" },
            { value: "revoked", label: "No texts" },
          ])}
          {sel("flag", "Needs attention", [
            { value: "", label: "Nothing selected" },
            { value: "nopin", label: "Property has no map pin" },
            { value: "noprop", label: "No property on file" },
            { value: "nophone", label: "No phone" },
            { value: "noemail", label: "No email" },
          ])}
          {sel("sort", "Sort", [
            { value: "name", label: "Last name" },
            { value: "new", label: "Newest first" },
            { value: "updated", label: "Recently changed" },
          ], "name")}
        </div>
      )}
    </div>
  );
}
