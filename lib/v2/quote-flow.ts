import { SERVICE_OPTIONS, publicRequestSchema } from "@/lib/crm/quote-shared";
import { serviceAreas } from "@/lib/content/service-areas";
import { services as siteServices } from "@/lib/content/services";
import { DRIVEWAY_SIZE_LABELS } from "@/lib/content/winter-packages";
import { jobsFor, parseParts, servicesFor, type HousePartId, type ServiceOption } from "./house-parts";
import type { Season } from "./season";

/**
 * The one-question-at-a-time quote request, as plain data and pure functions.
 *
 * What it sends is exactly what the current request form sends
 * (components/crm-public/request-form.tsx): the same fields, checked by the
 * same schema (publicRequestSchema), to the same address (/api/crm/request).
 * The extra answers (storeys, driveway size, timing) are written into the
 * existing "details" text, so nothing new is stored and nothing downstream
 * changes.
 *
 * Nothing leaves the browser until the visitor presses Send.
 */

export const QUOTE_ENDPOINT = "/api/crm/request";
export const QUOTE_STORAGE_KEY = "pvs.quote";
/** Raise this when the saved shape changes: an older save is then dropped, never misread. */
export const QUOTE_STORAGE_VERSION = 1;
/** A half-finished request is kept this long on the visitor's own device. */
export const QUOTE_STORAGE_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

export const OTHER_TOWN = "Somewhere else";
export const TOWN_OPTIONS: readonly string[] = [...serviceAreas.map((a) => a.name), OTHER_TOWN];

export type QuoteDraft = {
  services: string[];
  /** House parts carried over from the house builder. */
  parts: HousePartId[];
  /** A service named in the address bar that is not on the form's list, e.g. "Junk Removal". */
  askedFor: string;
  streetAddress: string;
  /** One of TOWN_OPTIONS, or "". */
  town: string;
  /** Typed town, when town is OTHER_TOWN. */
  townOther: string;
  postalCode: string;
  /** Answers to the property questions, by question id. */
  property: Record<string, string>;
  timing: string;
  firstName: string;
  lastName: string;
  phone: string;
  email: string;
  smsOk: boolean;
  /** The visitor's own words. */
  note: string;
  /** Spam trap. A person never sees or fills it. */
  website: string;
};

export function emptyDraft(): QuoteDraft {
  return {
    services: [],
    parts: [],
    askedFor: "",
    streetAddress: "",
    town: "",
    townOther: "",
    postalCode: "",
    property: {},
    timing: "",
    firstName: "",
    lastName: "",
    phone: "",
    email: "",
    smsOk: false,
    note: "",
    website: "",
  };
}

// ---- Steps -----------------------------------------------------------------

export type QuoteStepId = "services" | "address" | "property" | "timing" | "name" | "contact" | "review";

/** The fields of the request each step is responsible for. Errors on other fields wait for their own step. */
export const QUOTE_STEPS: readonly { id: QuoteStepId; label: string; question: string; fields: readonly string[] }[] = [
  { id: "services", label: "What you need", question: "What can we help with?", fields: ["services"] },
  { id: "address", label: "Where", question: "Where is the property?", fields: ["streetAddress", "city", "postalCode"] },
  { id: "property", label: "The property", question: "A little about the property", fields: [] },
  { id: "timing", label: "When", question: "When would you like it done?", fields: [] },
  { id: "name", label: "Your name", question: "Who should we ask for?", fields: ["firstName", "lastName"] },
  { id: "contact", label: "Reach you", question: "How should we reach you?", fields: ["phone", "email", "smsOk"] },
  { id: "review", label: "Send", question: "Anything else we should know?", fields: ["details", "website"] },
];

export function stepIndex(id: string): number {
  const i = QUOTE_STEPS.findIndex((s) => s.id === id);
  return i < 0 ? 0 : i;
}

// ---- Property questions ----------------------------------------------------

export type PropertyQuestion = {
  id: string;
  label: string;
  options: readonly string[];
  /** Asked only when one of these services is chosen. Empty: always asked. */
  forServices: readonly ServiceOption[];
};

export const NOT_SURE = "Not sure";

export const PROPERTY_QUESTIONS: readonly PropertyQuestion[] = [
  {
    id: "kind",
    label: "What kind of property is it?",
    options: ["My home", "A rental I own", "A business"],
    forServices: [],
  },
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
  return PROPERTY_QUESTIONS.filter(
    (q) => q.forServices.length === 0 || q.forServices.some((s) => servicesPicked.includes(s))
  );
}

export const TIMING_OPTIONS: readonly string[] = ["As soon as you can", "In the next few weeks", "Just planning ahead"];

// ---- From the address bar ---------------------------------------------------

/** Service page names (lib/content/services.ts) matched to the request form's list. */
const SLUG_TO_OPTION: Record<string, ServiceOption> = {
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
 * own on the form (hedge trimming, junk removal) ticks "Something else" and
 * its name is written into the request, so it is never lost.
 */
export function preselectForSlug(slug: string | null | undefined): { option: ServiceOption; askedFor: string } | null {
  const key = (slug ?? "").trim().toLowerCase();
  if (!key) return null;
  const direct = SLUG_TO_OPTION[key];
  if (direct) return { option: direct, askedFor: "" };
  const known = siteServices.find((s) => s.slug === key);
  return known ? { option: "Something else", askedFor: known.name } : null;
}

/** Adds what the address bar asks for to a draft. Never removes an answer already given. */
export function applyQuery(
  draft: QuoteDraft,
  query: { service?: string | null; parts?: string | null },
  season: Season
): QuoteDraft {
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
  next.services = SERVICE_OPTIONS.filter((s) => next.services.includes(s));
  return next;
}

// ---- What is sent -----------------------------------------------------------

export function cityOf(draft: QuoteDraft): string {
  return (draft.town === OTHER_TOWN ? draft.townOther : draft.town).trim();
}

/** The extra answers and the visitor's own words, as the one "details" text the request already has. */
export function composeDetails(draft: QuoteDraft, season: Season): string {
  const lines: string[] = [];
  const jobs = jobsFor(draft.parts, season);
  if (jobs.length) lines.push(`Picked on the house: ${jobs.join("; ")}.`);
  if (draft.askedFor.trim()) lines.push(`Asked about: ${draft.askedFor.trim()}.`);
  for (const q of questionsFor(draft.services)) {
    const answer = draft.property[q.id];
    if (answer) lines.push(`${q.label} ${answer}.`);
  }
  if (draft.timing) lines.push(`Timing: ${draft.timing}.`);
  const note = draft.note.trim();
  if (note) lines.push(lines.length ? `\n${note}` : note);
  return lines.join("\n");
}

/** The body posted to QUOTE_ENDPOINT: field for field what the current request form posts. */
export function buildPayload(draft: QuoteDraft, season: Season) {
  return {
    firstName: draft.firstName,
    lastName: draft.lastName,
    phone: draft.phone,
    email: draft.email,
    streetAddress: draft.streetAddress,
    city: cityOf(draft),
    postalCode: draft.postalCode,
    details: composeDetails(draft, season),
    website: draft.website,
    services: SERVICE_OPTIONS.filter((s) => draft.services.includes(s)) as string[],
    smsOk: draft.smsOk,
  };
}

export type StepErrors = Record<string, string>;

/**
 * What is wrong with one step, by field. The request is run through the SAME
 * schema the server uses; only the problems that belong to this step are
 * reported, so the first-name rule does not fire on the services step.
 */
export function stepErrors(stepId: QuoteStepId, draft: QuoteDraft, season: Season): StepErrors {
  const errors: StepErrors = {};
  const step = QUOTE_STEPS[stepIndex(stepId)];
  if (stepId === "services" && draft.services.length === 0) {
    errors.services = "Pick at least one. Not sure? Choose Something else.";
  }
  if (stepId === "address" && draft.town === OTHER_TOWN && !draft.townOther.trim()) {
    errors.city = "Please type the town.";
  }
  const parsed = publicRequestSchema.safeParse(buildPayload(draft, season));
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const field = String(issue.path[0] ?? "");
      if (step.fields.includes(field) && !errors[field]) errors[field] = issue.message;
    }
  }
  return errors;
}

/** The first step that still has a problem, or null when the request is ready to send. */
export function firstStepWithErrors(draft: QuoteDraft, season: Season): QuoteStepId | null {
  for (const step of QUOTE_STEPS) {
    if (Object.keys(stepErrors(step.id, draft, season)).length) return step.id;
  }
  return null;
}

// ---- Saved answers (this device only) ---------------------------------------

export type SavedQuote = { v: number; at: number; step: QuoteStepId; draft: QuoteDraft };

export function serializeSaved(draft: QuoteDraft, step: QuoteStepId, now: number = Date.now()): string {
  // The spam trap is never saved: a browser extension that filled it once must not block the visitor for good.
  const saved: SavedQuote = { v: QUOTE_STORAGE_VERSION, at: now, step, draft: { ...draft, website: "" } };
  return JSON.stringify(saved);
}

const str = (v: unknown, max: number): string => (typeof v === "string" ? v.slice(0, max) : "");

/**
 * Reads a save back, trusting nothing in it: wrong version, too old, or not
 * the expected shape gives null, and every field is cut to the length the
 * server allows.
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
  const d = (saved.draft ?? {}) as Record<string, unknown>;
  if (typeof d !== "object") return null;
  const property: Record<string, string> = {};
  if (d.property && typeof d.property === "object") {
    for (const q of PROPERTY_QUESTIONS) {
      const answer = (d.property as Record<string, unknown>)[q.id];
      if (typeof answer === "string" && q.options.includes(answer)) property[q.id] = answer;
    }
  }
  const town = str(d.town, 80);
  const timing = str(d.timing, 80);
  const draft: QuoteDraft = {
    services: Array.isArray(d.services) ? SERVICE_OPTIONS.filter((s) => (d.services as unknown[]).includes(s)) : [],
    parts: Array.isArray(d.parts) ? parseParts((d.parts as unknown[]).filter((p) => typeof p === "string").join(",")) : [],
    askedFor: str(d.askedFor, 80),
    streetAddress: str(d.streetAddress, 200),
    town: TOWN_OPTIONS.includes(town) ? town : "",
    townOther: str(d.townOther, 80),
    postalCode: str(d.postalCode, 20),
    property,
    timing: TIMING_OPTIONS.includes(timing) ? timing : "",
    firstName: str(d.firstName, 60),
    lastName: str(d.lastName, 60),
    phone: str(d.phone, 40),
    email: str(d.email, 200),
    smsOk: d.smsOk === true,
    note: str(d.note, 2000),
    website: "",
  };
  const step = QUOTE_STEPS.some((s) => s.id === saved.step) ? (saved.step as QuoteStepId) : "services";
  return { draft, step };
}

/** True when the visitor has answered anything worth keeping. */
export function hasAnswers(draft: QuoteDraft): boolean {
  const blank = emptyDraft();
  return (Object.keys(blank) as (keyof QuoteDraft)[]).some((k) => JSON.stringify(draft[k]) !== JSON.stringify(blank[k]));
}
