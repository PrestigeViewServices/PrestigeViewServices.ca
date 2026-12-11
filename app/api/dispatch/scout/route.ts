import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { DISPATCH_APP_ORIGIN } from "@/lib/dispatch-embed";
import { dispatchSsoConfig, verifyDispatchMember } from "@/lib/dispatch-sso";
import {
  APP_LIMITS, MAX_SAVED_CM, RATE, SIGN_IN_UNREACHABLE, appError, bearerToken, corsHeaders, isAllowedOrigin, isWrite, parseAppCall,
  type AppErrorCode,
} from "@/lib/pass-advisor/app-api";
import type { ScoutAnswer, ScoutAppCall, ScoutRole } from "@/lib/pass-advisor/app-contract";
import { planIsStale, toAppView } from "@/lib/pass-advisor/app-view";
import { SCOUT_PATH } from "@/lib/pass-advisor/brand";
import { measurementTime } from "@/lib/pass-advisor/run-shared";
import type { RunTrigger, ScoutView } from "@/lib/pass-advisor/server/records";
import { runScout } from "@/lib/pass-advisor/server/run";
import { addMeasurement, loadView, setStormState } from "@/lib/pass-advisor/server/store";
import { TOWNS } from "@/lib/pass-advisor/types";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import { siteConfig } from "@/lib/site";

/**
 * Scout in My PVS: the My PVS app calls this straight from the browser so a
 * dispatcher sees Scout's snow plan inside the app. The shared shapes are in
 * lib/pass-advisor/app-contract.ts (the app keeps an identical copy).
 *
 *   POST /api/dispatch/scout
 *   Authorization: Bearer <the user's My PVS session token>
 *   Content-Type: application/json
 *   body: a ScoutAppCall
 *
 * Who is asking comes only from My PVS's own sign-in server and their account
 * row, read as them (lib/dispatch-sso.ts verifyDispatchMember). Nothing in
 * the body says who anyone is.
 *
 * Every action does exactly what the same button on the website's Scout page
 * does (app/admin/pass-advisor/actions.ts and page.tsx): it saves through the
 * same store functions, asks the rules engine for a fresh plan with the same
 * trigger, and records who did it, as "My PVS: <name>". Every answer that
 * succeeds carries the fresh view.
 *
 * Every answer is Cache-Control: no-store, with the CORS headers for the
 * caller's address when it is on the list. Errors are plain words; the cause
 * goes to the server log as a short tag only.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// "run", and a view of a stale plan, pull the weather, and a slow feed takes a while to give up.
export const maxDuration = 60;

const NO_STORE = { "Cache-Control": "no-store" };
const SCOUT_URL = `${siteConfig.url.replace(/\/+$/, "")}${SCOUT_PATH}`;
const NO_STORM = "There is no snow event to change yet.";

/** The preflight a browser sends before the real call. Answered only for an address on the list. */
export async function OPTIONS(req: Request) {
  const origin = req.headers.get("origin");
  if (!isAllowedOrigin(origin, DISPATCH_APP_ORIGIN)) {
    return new NextResponse(null, { status: 403, headers: { ...NO_STORE, Vary: "Origin" } });
  }
  return new NextResponse(null, { status: 204, headers: { ...NO_STORE, ...corsHeaders(origin, DISPATCH_APP_ORIGIN) } });
}

export async function POST(req: Request) {
  const origin = req.headers.get("origin");
  const reply = (status: number, body: ScoutAnswer, extra: Record<string, string> = {}) =>
    NextResponse.json(body, { status, headers: { ...NO_STORE, ...corsHeaders(origin, DISPATCH_APP_ORIGIN), ...extra } });
  const refuse = (code: AppErrorCode, message?: string, status?: number) => {
    const e = appError(code, message, status);
    return reply(e.status, e.body, code === "too_many" ? { "Retry-After": "600" } : {});
  };

  let tag = "start";
  try {
    // Only the My PVS app's own addresses. A browser always states where a cross-site call came from.
    if (!isAllowedOrigin(origin, DISPATCH_APP_ORIGIN)) return refuse("forbidden", "Not allowed from here.");

    const token = bearerToken(req.headers.get("authorization"));
    const cfg = dispatchSsoConfig();
    if (!cfg) return refuse("not_configured");
    if (!getDb()) return refuse("no_database");
    if (!token) return refuse("signed_out");

    // Before asking My PVS anything: a cap per network address, so nobody can use this to hammer its sign-in server.
    tag = "ip-limit";
    const perIp = await rateLimit("scout-app-ip", clientIp(req), RATE.ip.limit, RATE.ip.windowSeconds);
    if (!perIp.ok) return refuse("too_many");

    tag = "sign-in";
    const who = await verifyDispatchMember(token, cfg);
    if (!who.ok) {
      if (who.reason === "bad-token") return refuse("signed_out");
      if (who.reason === "unreachable") return refuse("server", SIGN_IN_UNREACHABLE, 502);
      // No readable account row (a switched-off account cannot read its own) or not allowed.
      return refuse("forbidden");
    }

    tag = "body";
    const raw = await req.text();
    if (Buffer.byteLength(raw, "utf8") > APP_LIMITS.maxBodyBytes) return refuse("bad_request");
    let body: unknown;
    try {
      body = JSON.parse(raw);
    } catch {
      return refuse("bad_request");
    }
    const parsed = parseAppCall(body);
    if (!parsed.ok) return refuse("bad_request", parsed.message);
    const call = parsed.call;

    tag = "user-limit";
    const rate = isWrite(call) ? RATE.write : RATE.view;
    const perUser = await rateLimit(isWrite(call) ? "scout-app-write" : "scout-app-view", who.userId, rate.limit, rate.windowSeconds);
    if (!perUser.ok) return refuse("too_many");

    tag = call.action;
    const out = await act(call, { by: `My PVS: ${who.name}`, role: who.role });
    if ("error" in out) return refuse(out.error, out.message, out.status);
    return reply(200, out.notice ? { ok: true, view: out.view, notice: out.notice } : { ok: true, view: out.view });
  } catch (err) {
    // A short tag only: no token, no body, no error text (it can name tables or files).
    console.error(`Scout app call failed at ${tag}:`, err instanceof Error ? err.name : "unknown");
    return refuse("server");
  }
}

type Outcome =
  | { view: ReturnType<typeof toAppView>; notice?: string }
  | { error: AppErrorCode; message?: string; status?: number };

/** The stored view, as the app is shown it. */
function shown(view: ScoutView, role: ScoutRole, notice?: string): Outcome {
  const now = Date.now();
  const v = toAppView(view, { role, now, scoutUrl: SCOUT_URL });
  return notice ? { view: v, notice } : { view: v };
}

/**
 * After a change: ask the rules engine for a new plan, then answer with the fresh view.
 * The same words as the website's own buttons when the new plan could not be made.
 */
async function replan(trigger: RunTrigger, by: string, role: ScoutRole, okMessage: string): Promise<Outcome> {
  const res = await runScout({ trigger, by });
  revalidatePath(SCOUT_PATH);
  const view = await loadView(Date.now());
  if (!view) return { error: "no_database" };
  return shown(view, role, res.ok ? okMessage : `Saved, but the plan could not be updated: ${res.error}`);
}

async function act(call: ScoutAppCall, a: { by: string; role: ScoutRole }): Promise<Outcome> {
  const { by, role } = a;
  switch (call.action) {
    case "view": {
      // As the website's Today page: a stale plan is checked again first, and a check that fails never takes the screen down.
      const first = Date.now();
      const view = await loadView(first);
      if (!view) return { error: "no_database" };
      if (!planIsStale(view, first)) return shown(view, role);
      try {
        const res = await runScout({ trigger: "view" });
        if (!res.ok) return shown(view, role, "Could not refresh");
        const again = await loadView(Date.now());
        return shown(again ?? view, role);
      } catch {
        return shown(view, role, "Could not refresh");
      }
    }

    case "run": {
      // The Refresh button: pull the weather now and plan again.
      const res = await runScout({ trigger: "manual", forcePull: true, by });
      revalidatePath(SCOUT_PATH);
      if (!res.ok) return { error: "server", message: `Could not refresh: ${res.error}` };
      const view = await loadView(Date.now());
      if (!view) return { error: "no_database" };
      return shown(
        view,
        role,
        res.pulled ? "Weather pulled and plan updated." : "Plan updated. The weather was pulled minutes ago, so it was not pulled again."
      );
    }

    case "measured": {
      // "Measured at the yard": the website's own limit, and the time is now (the app sends no clock time).
      if (call.cm > MAX_SAVED_CM) {
        return { error: "bad_request", message: `Enter the total snow since it started, in centimetres, from 0 to ${MAX_SAVED_CM}.` };
      }
      const now = Date.now();
      const view = await loadView(now);
      if (!view) return { error: "no_database" };
      const when = measurementTime(now, "", view.config.timezone);
      if (!when.ok) return { error: "bad_request", message: when.message };
      const depth = Math.round(call.cm * 10) / 10;
      const note = (call.note ?? "").slice(0, APP_LIMITS.maxNoteChars);
      await addMeasurement(note ? { town: call.town, cm: depth, at: when.at, note } : { town: call.town, cm: depth, at: when.at }, by);
      return replan("measured", by, role, `Saved: ${depth} cm in ${view.config.towns[call.town].name}.`);
    }

    case "pass_done": {
      const view = await loadView(Date.now());
      if (!view) return { error: "no_database" };
      const storm = view.storm && view.storm.status === "open" ? view.storm : null;
      if (!storm) return { error: "bad_request", message: NO_STORM };
      const run = view.run;
      const planned = run ? TOWNS.flatMap((town) => run.plan.towns[town].passes.map((p) => p.id)) : [];
      const known = planned.includes(call.passId) || (!call.done && storm.state.donePassIds.includes(call.passId));
      if (!known) return { error: "bad_request", message: "That pass is no longer in the plan. Reload and try again." };
      const ids = storm.state.donePassIds.filter((id) => id !== call.passId);
      if (call.done) ids.push(call.passId);
      await setStormState(storm.id, { donePassIds: ids }, by);
      return replan("state", by, role, call.done ? "Marked done." : "Marked not done.");
    }

    case "unit_down": {
      const view = await loadView(Date.now());
      if (!view) return { error: "no_database" };
      if (!view.config.units.some((u) => u.id === call.unit)) return { error: "bad_request", message: "That unit is not in the fleet list." };
      const storm = view.storm && view.storm.status === "open" ? view.storm : null;
      if (!storm) return { error: "bad_request", message: NO_STORM };
      const list = storm.state.down.filter((u) => u !== call.unit);
      if (call.down) list.push(call.unit);
      await setStormState(storm.id, { down: list }, by);
      const message = call.down
        ? `${call.unit} is marked down. The plan now uses the breakdown routes.`
        : list.length === 0
          ? `${call.unit} is back. The plan is on the normal routes again.`
          : `${call.unit} is back. ${list.join(", ")} still down.`;
      return replan("breakdown", by, role, message);
    }
  }
}
