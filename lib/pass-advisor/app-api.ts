import type { ScoutAnswer, ScoutAppCall, ScoutTownId } from "./app-contract";
import { SCOUT_NAME } from "./brand";
import { TOWNS } from "./types";

/**
 * Scout in My PVS: the request side of POST /api/dispatch/scout, kept pure
 * so it can be tested without a server. It reads the body the app sends,
 * decides which browser addresses may call, and holds the plain-word answers
 * for every refusal.
 *
 * Nothing here reads the sign-in: who is asking, and at what level, comes
 * only from lib/dispatch-sso.ts verifyDispatchMember. A body that names a
 * role or a person is refused as junk.
 */

// ---------------------------------------------------------------------------
// Limits (the contract's, see app-contract.ts)
// ---------------------------------------------------------------------------

export const APP_LIMITS = {
  /** Total new snow since the event began, cm. The website's own form takes 0 to 150: see MAX_SAVED_CM. */
  maxCm: 200,
  maxNoteChars: 200,
  maxPassIdChars: 200,
  /** Unit ids are short ("TR1"); the real check is against the configured fleet. */
  maxUnitChars: 40,
  /** The storm id the screen showed, optional on pass_done and unit_down. */
  maxStormIdChars: 100,
  /** The whole JSON body, bytes. A real call is well under 1 KB. */
  maxBodyBytes: 4096,
  /** A Dispatch session token, characters. */
  minTokenChars: 20,
  maxTokenChars: 8192,
} as const;

/**
 * The website's own "Measured at the yard" form refuses more than 150 cm as a
 * slip of the thumb (app/admin/pass-advisor/actions.ts). The app is held to
 * the same rule, so a depth the website would refuse is not saved from the
 * app either.
 */
export const MAX_SAVED_CM = 150;

/** Requests per signed-in person, per ten minutes. */
export const RATE = {
  /** Opening or reloading the screen. */
  view: { limit: 120, windowSeconds: 600 },
  /** Anything that saves, and "run" (which pulls the weather). */
  write: { limit: 20, windowSeconds: 600 },
  /**
   * Fresh plans asked for by a save or "run" from the app, all users together, per hour. Past it a change is still
   * saved, but the plan waits for Scout's next scheduled run.
   */
  replanAll: { limit: 60, windowSeconds: 3600 },
  /** Per network address, before the sign-in is even checked. */
  ip: { limit: 300, windowSeconds: 600 },
} as const;

export function isWrite(call: ScoutAppCall): boolean {
  return call.action !== "view";
}

// ---------------------------------------------------------------------------
// The body
// ---------------------------------------------------------------------------

export type ParsedCall = { ok: true; call: ScoutAppCall } | { ok: false; message: string };

const ACTIONS = ["view", "run", "measured", "pass_done", "unit_down"] as const;
const KEYS: Record<(typeof ACTIONS)[number], readonly string[]> = {
  view: ["action"],
  run: ["action"],
  measured: ["action", "town", "cm", "note"],
  pass_done: ["action", "passId", "done", "stormId"],
  unit_down: ["action", "unit", "down", "stormId"],
};

// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f]/;
// eslint-disable-next-line no-control-regex
const CONTROL_ALL = /[\u0000-\u001f\u007f]+/g;

const BAD = (message: string): ParsedCall => ({ ok: false, message });
const NOT_UNDERSTOOD = "That request was not understood. Update My PVS and try again.";

function isPlainObject(v: unknown): v is Record<string, unknown> {
  if (v === null || typeof v !== "object" || Array.isArray(v)) return false;
  const proto = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
}

function isTown(v: unknown): v is ScoutTownId {
  return typeof v === "string" && (TOWNS as string[]).includes(v);
}

/** A short id from the app: a string of 1 to `max` characters, no control characters, no spaces at either end. */
function shortId(v: unknown, max: number): string | null {
  if (typeof v !== "string") return null;
  if (v.length === 0 || v.length > max || v.trim() !== v || CONTROL.test(v)) return null;
  return v;
}

/** The optional stormId: null when it is left out, false when it is there but not a proper id. */
function stormIdOf(body: Record<string, unknown>): string | null | false {
  if (body.stormId === undefined) return null;
  return shortId(body.stormId, APP_LIMITS.maxStormIdChars) ?? false;
}

/**
 * The body the app sent, checked against the contract. Unknown actions,
 * missing or wrong-typed fields, and any field the action does not take are
 * refused, so nothing unexpected reaches the saving code.
 */
export function parseAppCall(body: unknown): ParsedCall {
  if (!isPlainObject(body)) return BAD(NOT_UNDERSTOOD);
  const action = body.action;
  if (typeof action !== "string" || !(ACTIONS as readonly string[]).includes(action)) return BAD(NOT_UNDERSTOOD);
  const a = action as (typeof ACTIONS)[number];
  for (const key of Object.keys(body)) if (!KEYS[a].includes(key)) return BAD(NOT_UNDERSTOOD);

  switch (a) {
    case "view":
      return { ok: true, call: { action: "view" } };
    case "run":
      return { ok: true, call: { action: "run" } };
    case "measured": {
      if (!isTown(body.town)) return BAD("Pick the town.");
      const cm = body.cm;
      if (typeof cm !== "number" || !Number.isFinite(cm) || cm < 0 || cm > APP_LIMITS.maxCm) {
        return BAD(`Enter the total snow since it started, in centimetres, from 0 to ${MAX_SAVED_CM}.`);
      }
      if (body.note !== undefined && typeof body.note !== "string") return BAD(NOT_UNDERSTOOD);
      const note = typeof body.note === "string" ? body.note.replace(CONTROL_ALL, " ").trim() : "";
      if (note.length > APP_LIMITS.maxNoteChars) return BAD(`Keep the note to ${APP_LIMITS.maxNoteChars} characters.`);
      return { ok: true, call: note ? { action: "measured", town: body.town, cm, note } : { action: "measured", town: body.town, cm } };
    }
    case "pass_done": {
      const passId = shortId(body.passId, APP_LIMITS.maxPassIdChars);
      if (!passId || typeof body.done !== "boolean") return BAD("That pass could not be found. Reload and try again.");
      const storm = stormIdOf(body);
      if (storm === false) return BAD(NOT_UNDERSTOOD);
      return { ok: true, call: storm ? { action: "pass_done", passId, done: body.done, stormId: storm } : { action: "pass_done", passId, done: body.done } };
    }
    case "unit_down": {
      const unit = shortId(body.unit, APP_LIMITS.maxUnitChars);
      if (!unit || typeof body.down !== "boolean") return BAD("That unit is not in the fleet list.");
      const storm = stormIdOf(body);
      if (storm === false) return BAD(NOT_UNDERSTOOD);
      return { ok: true, call: storm ? { action: "unit_down", unit, down: body.down, stormId: storm } : { action: "unit_down", unit, down: body.down } };
    }
  }
}

// ---------------------------------------------------------------------------
// Changes to the storm, worked out against the row as it is now
// ---------------------------------------------------------------------------

/** The done-pass list after marking one pass done or not done. Order kept; the pass goes last when it is added. */
export function passDoneEdit(current: readonly string[], passId: string, done: boolean): string[] {
  const out = current.filter((id) => id !== passId);
  if (done) out.push(passId);
  return out;
}

/** The units-down list after marking one unit down or back. */
export function unitDownEdit(current: readonly string[], unit: string, down: boolean): string[] {
  const out = current.filter((u) => u !== unit);
  if (down) out.push(unit);
  return out;
}

/** The storm the screen showed is not the one open now. */
export function stormMoved(call: ScoutAppCall, openStormId: string | null): boolean {
  if (call.action !== "pass_done" && call.action !== "unit_down") return false;
  return call.stormId !== undefined && call.stormId !== openStormId;
}

/** How the app names a person in the activity log: their name and the start of their account id. */
export function appActor(name: string, userId: string): string {
  return `My PVS: ${name} (${userId.slice(0, 8)})`;
}

// ---------------------------------------------------------------------------
// One fresh plan at a time
// ---------------------------------------------------------------------------

/**
 * Runs `work` only when `claim` gets the lock, and always gives the lock back
 * afterwards, even when `work` throws. A failed or throwing claim counts as
 * "someone else has it": the caller then reads the stored plan instead of
 * starting a second run. A release that fails is ignored (the lock runs out
 * on its own).
 */
export async function singleFlight<T>(
  claim: () => Promise<string | null>,
  release: (token: string) => Promise<void>,
  work: () => Promise<T>
): Promise<{ ran: true; value: T } | { ran: false }> {
  let token: string | null = null;
  try {
    token = await claim();
  } catch {
    token = null;
  }
  if (!token) return { ran: false };
  try {
    return { ran: true, value: await work() };
  } finally {
    await release(token).catch(() => {});
  }
}

/** What the app is told when a fresh plan did not happen, or was not needed. */
export const NOTICES = {
  nothingToChange: "Nothing to change.",
  savedLater: `Saved. ${SCOUT_NAME} will update the plan on its next scheduled run.`,
  /** "run" when the app has asked for many fresh plans this hour: nothing was done. */
  runLater: `${SCOUT_NAME} has made many fresh plans this hour. It will update the plan on its next scheduled run.`,
  busy: `${SCOUT_NAME} is already updating the plan. Refresh in a minute.`,
  stormMoved: "The snow event changed. Refresh and try again.",
} as const;

/** The session token from "Authorization: Bearer <token>", or null when it is missing or the wrong shape. */
export function bearerToken(header: string | null | undefined): string | null {
  const m = /^Bearer ([^\s]+)$/i.exec((header ?? "").trim());
  if (!m) return null;
  const token = m[1];
  if (token.length < APP_LIMITS.minTokenChars || token.length > APP_LIMITS.maxTokenChars) return null;
  return token;
}

// ---------------------------------------------------------------------------
// Who may call from a browser
// ---------------------------------------------------------------------------

/** The My PVS app's addresses. The configured Dispatch app address (DISPATCH_APP_ORIGIN) is added by the route. */
export const APP_ORIGINS: readonly string[] = ["https://app.prestigeviewservices.ca", "https://pvs-command.vercel.app"];

/** A bare https origin ("https://host[:port]"), or null. Plain http only for a local test stand-in. */
function cleanOrigin(raw: string | null | undefined): string | null {
  if (typeof raw !== "string" || raw === "" || raw.length > 200) return null;
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  const local = u.hostname === "localhost" || u.hostname === "127.0.0.1";
  if (u.protocol !== "https:" && !(u.protocol === "http:" && local)) return null;
  return u.origin;
}

/** The exact addresses allowed: the app's own, plus the configured Dispatch app address when it is a proper one. No wildcard, ever. */
export function allowedOrigins(extraOrigin?: string | null): string[] {
  const out = [...APP_ORIGINS];
  const extra = cleanOrigin(extraOrigin);
  if (extra && extra === (extraOrigin ?? "").replace(/\/+$/, "") && !out.includes(extra)) out.push(extra);
  return out;
}

export function isAllowedOrigin(origin: string | null | undefined, extraOrigin?: string | null): boolean {
  return typeof origin === "string" && allowedOrigins(extraOrigin).includes(origin);
}

/**
 * The CORS answer for a request from `origin`. Always "Vary: Origin" (so a
 * cache never hands one address's answer to another); the allow headers only
 * for an address on the list, echoed exactly. No cookies are ever allowed:
 * the app sends its session in the Authorization header.
 */
export function corsHeaders(origin: string | null | undefined, extraOrigin?: string | null): Record<string, string> {
  const headers: Record<string, string> = { Vary: "Origin" };
  if (!isAllowedOrigin(origin, extraOrigin)) return headers;
  headers["Access-Control-Allow-Origin"] = origin as string;
  headers["Access-Control-Allow-Methods"] = "POST, OPTIONS";
  headers["Access-Control-Allow-Headers"] = "authorization, content-type";
  headers["Access-Control-Max-Age"] = "600";
  return headers;
}

// ---------------------------------------------------------------------------
// Refusals, in plain words
// ---------------------------------------------------------------------------

export type AppErrorCode = Extract<ScoutAnswer, { ok: false }>["error"];

export const APP_ERRORS: Record<AppErrorCode, { status: number; message: string }> = {
  signed_out: { status: 401, message: "Please sign in to My PVS again." },
  forbidden: { status: 403, message: `Your account cannot use ${SCOUT_NAME}. Ask the owner if you need it.` },
  // Also sent with status 409 (and NOTICES.stormMoved) when the stormId in the call is no longer the open snow event.
  bad_request: { status: 400, message: NOT_UNDERSTOOD },
  not_configured: { status: 503, message: `${SCOUT_NAME} is not connected to My PVS yet. Ask the owner to finish the setup.` },
  no_database: { status: 503, message: `${SCOUT_NAME} is not set up on the website yet.` },
  too_many: { status: 429, message: "Too many requests. Wait a few minutes and try again." },
  server: { status: 500, message: "Something went wrong. Try again in a minute." },
};

/** A refusal as the app reads it, with the HTTP status that goes with it. */
export function appError(code: AppErrorCode, message?: string, status?: number): { status: number; body: ScoutAnswer } {
  const e = APP_ERRORS[code];
  return { status: status ?? e.status, body: { ok: false, error: code, message: message ?? e.message } };
}

/** Said when My PVS's own sign-in server could not be reached to check the session. */
export const SIGN_IN_UNREACHABLE = "Could not reach My PVS to check your sign-in. Try again in a minute.";
