// Scout in My PVS: the contract between the website (prestigeviewservices.ca, where Scout runs)
// and the My PVS app (pvs-dispatch). Both sides keep an identical copy of these types.
//
// Path:   the app screen calls POST https://prestigeviewservices.ca/api/dispatch/scout directly from the browser,
//         with header "Authorization: Bearer <the user's My PVS (Supabase) access token>" and a JSON ScoutAppCall body.
//         The website trusts nothing in the token as sent: it asks My PVS's own sign-in server who the token belongs
//         to (GET <dispatch project address>/auth/v1/user), then reads that person's cmd_profiles row AS THEM
//         (role, full_name, is_tablet, disabled_at) and, if readable, their cmd_account_caps switches, the same way
//         lib/dispatch-sso.ts verifyDispatchAdmin already does. Allowed: role admin, manager or dispatcher, not a
//         shared tablet login, not disabled, and "advisor.use" not switched off for that account. The role and name
//         come only from that check, never from the request body.
//         CORS: only https://app.prestigeviewservices.ca and https://pvs-command.vercel.app (plus the configured
//         Dispatch app origin when set). No cookies. Answers are Cache-Control: no-store.
//         No new secret is needed: the Dispatch project address and publishable key are already configured on
//         production for the one sign-in hand-over (lib/dispatch-sso.ts dispatchSsoConfig).
// No customer addresses, phone numbers or emails ever cross. Money is sent only when role is "admin".
// Times are epoch milliseconds. Text is plain English with no em dashes.

export type ScoutRole = "admin" | "manager" | "dispatcher";
export type ScoutTownId = "petawawa" | "pembroke";

/** The request body the app sends. Who is asking comes from the sign-in check, never from the body. Limits: 0 <= cm <= 200, note <= 200 chars, passId <= 200 chars, unit must be a configured unit id, stormId <= 100 chars. stormId (optional, the storm.id the screen showed): when it is not the open snow event the answer is HTTP 409 with error "bad_request"; refresh the view. */
export type ScoutAppCall =
  | { action: "view" }
  | { action: "run" }
  | { action: "measured"; town: ScoutTownId; cm: number; note?: string }
  | { action: "pass_done"; passId: string; done: boolean; stormId?: string }
  | { action: "unit_down"; unit: string; down: boolean; stormId?: string };

export type ScoutAnswer =
  | { ok: true; view: ScoutAppView; notice?: string }
  | { ok: false; error: "signed_out" | "forbidden" | "bad_request" | "not_configured" | "no_database" | "too_many" | "server"; message: string };

export type ScoutAppView = {
  /** When this plan was made, or null before Scout's first run. */
  madeAt: number | null;
  /** What made it: "cron" | "manual" | "view" | "breakdown" | "measured" | "state", or null. */
  trigger: string | null;
  timezone: string;
  /** Link to the full Scout page on the website (owner only can open it). */
  scoutUrl: string;
  storm: {
    id: string;
    label: string;
    /** Shadow mode: Scout plans, nothing goes to the crews yet. */
    shadow: boolean;
    published: boolean;
    version: number | null;
    /** Crew who tapped "I read it" on the published version, and how many could. */
    readBy: { name: string; crew: string; at: number }[];
    crewTotal: number;
  } | null;
  shadowEventsLeft: number;
  /** Units marked down. Any entry means the breakdown route set is in use. */
  down: string[];
  /** Every configured unit, so the screen can offer the "down" switch. */
  units: { id: string; town: ScoutTownId; label: string }[];
  towns: ScoutAppTown[]; // always both towns, Petawawa first
  /** What changed since the run before, one line each. Empty when nothing material. */
  changes: string[];
  /** The plan in plain words (rules or AI), paragraphs separated by blank lines. */
  explanation: string;
  explanationBy: "rules" | "ai";
  crew: {
    shifts: { who: string; town: ScoutTownId; reportAt: number; endAt: number; hours: number; limitHours: number; overLimit: boolean }[];
    secondCrew: { needed: boolean; reason: string };
  };
  /** Settings still blank or stand-ins in use, plain words. The screen shows a "Scout is not fully set up" note when non-empty. */
  setup: string[];
  /** Weather feeds: which are fresh and which failed. */
  feeds: { feed: string; town: ScoutTownId | "all"; ok: boolean; ageMinutes: number }[];
  /** Yard measurements in the last 48 hours, newest first. */
  measurements: { town: ScoutTownId; cm: number; at: number; by: string | null; note: string | null }[];
  /** Only when role is "admin". */
  money: { totalCostCents: number; costPerContractDrivewayCents: number; netCents: number; paysForItself: boolean; verdict: string; complete: boolean } | null;
};

export type ScoutAppTown = {
  town: ScoutTownId;
  name: string; // "Petawawa" | "Pembroke"
  status: "GO" | "STANDBY" | "STAND_DOWN";
  phase: "happening" | "imminent" | "watch" | "clear";
  headline: string;
  statusReason: string;
  event: {
    startAt: number; endAt: number; ongoing: boolean;
    cm: { low: number; likely: number; high: number };
    planCm: number; planBasis: string; fallenCm: number; toGoCm: number;
    peakRateCmH: number; snowType: "dry" | "average" | "wet";
    drift: "none" | "possible" | "likely";
    freezingRainMm: number;
    sourcesDisagree: boolean;
    measured: { cm: number; at: number } | null;
  } | null;
  tiers: { tier: "platinum" | "gold" | "silver" | "bronze"; serviced: boolean; passes: number; triggerCm: number; reason: string }[];
  passes: {
    id: string; kind: string; label: string; reason: string;
    reportAt: number; rollAt: number; finishAt: number;
    deadlineAt: number | null; late: boolean; lateByMin: number;
    done: boolean;
    units: { unit: string; rollAt: number; finishAt: number; routes: string[] }[];
  }[];
  flags: { level: "info" | "warn" | "critical"; code: string; text: string; why: string }[]; // critical first
  salt: { recommended: boolean; customers: number; applyAt: number | null; reason: string; slushClearBy: number | null };
  ridge: { cityPlowExpectedAt: number | null; returnPass: boolean; note: string };
  walkways: { name: string; serviced: boolean; startAt: number | null; finishAt: number | null; stops: number; reason: string }[];
  onCallCapacity: number;
  confidence: { score: number; level: "high" | "medium" | "low"; reasons: string[] };
};
