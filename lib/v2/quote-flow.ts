import { services as siteServices } from "@/lib/content/services";
import { DRIVEWAY_SIZE_LABELS } from "@/lib/content/winter-packages";
import { jobsFor, parseParts, servicesFor, type HousePartId } from "@/lib/v2/house-parts";
import { QUOTE_SERVICES, type QuoteService } from "@/lib/v2/quote-services";
import type { Season } from "@/lib/v2/season";

/**
 * The guided quote questions: pure logic, no React, so it can be tested.
 *
 * WHERE A REQUEST GOES. Nowhere new. The site takes requests through the
 * Aurora form (components/AuroraLeadForm.tsx) and that is the only place a
 * request is ever sent from. The Aurora form is another company's signed page
 * inside a frame: it takes no answers from this site, so nothing here can fill
 * it in. These questions are a PREPARATION step. They ask only what helps us
 * quote (what, what kind of property, when, anything else), turn the answers
 * into a short written request, and hand that to the visitor to paste into the
 * Aurora form's message box. Nothing in this file talks to a server, and
 * nothing here asks for a name, a phone number, an email or an address: the
 * Aurora form asks for those, once.
 */

/** Saved answers live in the browser only, under this key. */
export const QUOTE_STORAGE_KEY = "pvs.quote";
/** Bump when the saved shape changes: an old save is then dropped, never misread. */
export const QUOTE_STORAGE_VERSION = 2;
/** A saved draft older than this is dropped. */
export const QUOTE_STORAGE_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

export { QUOTE_SERVICES, type QuoteService };

export type QuoteDraft = {
  services: string[];
  /** Parts picked on the house builder, if the visitor came from it. */
  parts: HousePartId[];
  /** A service with no line of its own on the list, named in the address bar. */
  askedFor: string;
  /** Extra answers, keyed by question id. */
  property: Record<string, string>;
  timing: string;
  note: string;
};

export function emptyDraft(): QuoteDraft {
  return { services: [], parts: [], askedFor: "", property: {}, timing: "", note: "" };
}

// ---- Steps -----------------------------------------------------------------

export type QuoteStepId = "services" | "property" | "timing" | "review";

export const QUOTE_STEPS: readonly { id: QuoteStepId; label: string; question: string }[] = [
  { id: "services", label: "What you need", question: "What can we help with?" },
  { id: "property", label: "The property", question: "A little about the property" },
  { id: "timing", label: "When", question: "When would you like it done?" },
  { id: "review", label: "Your request", question: "Anything else we should know?" },
];

export const stepIndex = (id: QuoteStepId): number => QUOTE_STEPS.findIndex((s) => s.id === id);

export type PropertyQuestion = {
  id: string;
  label: string;
  options: readonly string[];
  /** Asked only when one of these services is picked. Empty means always. */
  forServices: readonly string[];
};

export const NOT_SURE = "Not sure";

export const PROPERTY_QUESTIONS: readonly PropertyQuestion[] = [
  { id: "kind", label: "What kind of property is it?", options: ["My home", "A rental I own", "A business"], forServices: [] },
  {
    id: "storeys",
    label: "How many storeys?",
    options: ["One", "Two", "Three or more", NOT_SURE],
    forServices: ["Window cleaning", "Gutter cleaning", "Pressure or house washing", "Holiday lights"],
  },
  {
    id: "driveway",
    label: "How big is the driveway?",
    // The same sizes the snow plans page uses.
    options: [...Object.values(DRIVEWAY_SIZE_LABELS), NOT_SURE],
    forServices: ["Snow removal"],
  },
  {
    id: "yard",
    label: "How big is the yard?",
    options: ["In-town lot", "Large lot", "Acreage", NOT_SURE],
    forServices: ["Lawn mowing", "Spring or fall cleanup", "Aeration, dethatching, overseeding"],
  },
];

export function questionsFor(servicesPicked: readonly string[]): PropertyQuestion[] {
  return PROPERTY_QUESTIONS.filter((q) => q.forServices.length === 0 || q.forServices.some((s) => servicesPicked.includes(s)));
}

export const TIMING_OPTIONS: readonly string[] = ["As soon as you can", "In the next few weeks", "Just planning ahead"];

// ---- From the address bar ---------------------------------------------------

/** Service page names (lib/content/services.ts) matched to the list above. */
const SLUG_TO_OPTION: Record<string, QuoteService> = {
  "lawn-mowing": "Lawn mowing",
  "spring-cleanup": "Spring or fall cleanup",
  "fall-cleanup": "Spring or fall cleanup",
  aeration: "Aeration, dethatching, overseeding",
  dethatching: "Aeration, dethatching, overseeding",
  overseeding: "Aeration, dethatching, overseeding",
  "window-cleaning": "Window cleaning",
  "gutter-cleaning": "Gutter cleaning",
  "pressure-washing": "Pressure or house washing",
  "house-washing": "Pressure or house washing",
  "snow-removal": "Snow removal",
  "seasonal-snow-contract": "Snow removal",
  "walkway-clearing": "Snow removal",
  "landscaping-services": "Interlock or landscaping",
};

/**
 * What "?service=gutter-cleaning" preselects. A service with no line of its
 * own (hedge trimming, junk removal) ticks "Something else" and its name is
 * written into the request, so it is never lost.
 */
export function preselectForSlug(slug: string | null | undefined): { option: QuoteService; askedFor: string } | null {
  const key = (slug ?? "").trim().toLowerCase();
  if (!key) return null;
  const direct = SLUG_TO_OPTION[key];
  if (direct) return { option: direct, askedFor: "" };
  const known = siteServices.find((s) => s.slug === key);
  return known ? { option: "Something else", askedFor: known.name } : null;
}

/** Adds what the address bar asks for to a draft. Never removes an answer already given. */
export function applyQuery(draft: QuoteDraft, query: { service?: string | null; parts?: string | null }, season: Season): QuoteDraft {
  const next: QuoteDraft = { ...draft, services: [...draft.services], parts: [...draft.parts] };
  const add = (option: string) => {
    if (!next.services.includes(option)) next.services.push(option);
  };
  const pre = preselectForSlug(query.service);
  if (pre) {
    add(pre.option);
    if (pre.askedFor) next.askedFor = pre.askedFor;
  }
  const parts = parseParts(query.parts);
  if (parts.length) {
    next.parts = parts;
    for (const s of servicesFor(parts, season)) add(s);
  }
  next.services = QUOTE_SERVICES.filter((s) => next.services.includes(s));
  return next;
}

// ---- The written request ----------------------------------------------------

/**
 * The answers as a short written request, for the visitor to paste into the
 * request form's message box. Plain lines, no prices, nothing personal.
 */
export function composeSummary(draft: QuoteDraft, season: Season): string {
  const lines: string[] = [];
  if (draft.services.length) lines.push(`I would like a quote for: ${draft.services.join(", ")}.`);
  const jobs = jobsFor(draft.parts, season);
  if (jobs.length) lines.push(`Picked on the house: ${jobs.join("; ")}.`);
  if (draft.askedFor.trim()) lines.push(`Asked about: ${draft.askedFor.trim()}.`);
  for (const q of questionsFor(draft.services)) {
    const answer = draft.property[q.id];
    if (answer) lines.push(`${q.label} ${answer}.`);
  }
  if (draft.timing) lines.push(`Timing: ${draft.timing}.`);
  const note = draft.note.trim();
  if (note) lines.push(note);
  return lines.join("\n");
}

// ---- Checking a step --------------------------------------------------------

export type StepErrors = Record<string, string>;

/** What is wrong with one step's answers. Only the first step has anything that must be answered. */
export function stepErrors(step: QuoteStepId, draft: QuoteDraft): StepErrors {
  if (step === "services" && draft.services.length === 0) return { services: "Pick at least one thing we can help with" };
  return {};
}

/** The first step that still needs an answer, or null when the request is ready. */
export function firstStepWithErrors(draft: QuoteDraft): QuoteStepId | null {
  return QUOTE_STEPS.find((s) => Object.keys(stepErrors(s.id, draft)).length > 0)?.id ?? null;
}

// ---- Saved answers (this device only) ---------------------------------------

export type SavedQuote = { v: number; at: number; step: QuoteStepId; draft: QuoteDraft };

export function serializeSaved(draft: QuoteDraft, step: QuoteStepId, now: number = Date.now()): string {
  const saved: SavedQuote = { v: QUOTE_STORAGE_VERSION, at: now, step, draft };
  return JSON.stringify(saved);
}

const str = (v: unknown, max: number): string => (typeof v === "string" ? v.slice(0, max) : "");

/**
 * Reads a save back, trusting nothing in it: wrong version, too old, or not
 * the expected shape gives null; unknown choices are dropped and free text is
 * cut to length. Anything else in the save (an older version kept a name and
 * a phone number) is ignored.
 */
export function parseSaved(raw: string | null | undefined, now: number = Date.now()): { draft: QuoteDraft; step: QuoteStepId } | null {
  if (!raw) return null;
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!data || typeof data !== "object") return null;
  const saved = data as Partial<SavedQuote>;
  if (saved.v !== QUOTE_STORAGE_VERSION) return null;
  if (typeof saved.at !== "number" || now - saved.at > QUOTE_STORAGE_MAX_AGE_MS || saved.at > now + 60_000) return null;
  if (!saved.draft || typeof saved.draft !== "object") return null;
  const d = saved.draft as Record<string, unknown>;
  const property: Record<string, string> = {};
  if (d.property && typeof d.property === "object") {
    for (const q of PROPERTY_QUESTIONS) {
      const answer = (d.property as Record<string, unknown>)[q.id];
      if (typeof answer === "string" && q.options.includes(answer)) property[q.id] = answer;
    }
  }
  const timing = str(d.timing, 80);
  const draft: QuoteDraft = {
    services: Array.isArray(d.services) ? QUOTE_SERVICES.filter((s) => (d.services as unknown[]).includes(s)) : [],
    parts: Array.isArray(d.parts) ? parseParts((d.parts as unknown[]).filter((p) => typeof p === "string").join(",")) : [],
    askedFor: str(d.askedFor, 80),
    property,
    timing: TIMING_OPTIONS.includes(timing) ? timing : "",
    note: str(d.note, 2000),
  };
  const step = QUOTE_STEPS.some((s) => s.id === saved.step) ? (saved.step as QuoteStepId) : "services";
  return { draft, step };
}

/** True when the visitor has answered anything worth keeping. */
export function hasAnswers(draft: QuoteDraft): boolean {
  const blank = emptyDraft();
  return (Object.keys(blank) as (keyof QuoteDraft)[]).some((k) => JSON.stringify(draft[k]) !== JSON.stringify(blank[k]));
}
