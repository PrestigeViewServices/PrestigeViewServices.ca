import type { Config, Plan, Tier, TownId, TownOutlook } from "../types";
import type { NoticePair } from "../ai-shared";
import { buildAiRequest, parseAiReply, screenAiReply } from "../ai-shared";
import { aiFacts, checkAiText, customerDrafts, noDashes } from "../text";

/**
 * Scout's AI layer: the one file that calls the Anthropic API.
 *
 * RULES FIRST, AI SECOND. The rules engine has already made every decision
 * and every number (status, pass count, start times, salt call). The model
 * only explains the finished plan in plain language and drafts the customer
 * notices. It never decides anything, and its words are thrown away when they
 * carry a number that is not in the fact sheet.
 *
 * WHAT IS SENT, and nothing else:
 *  - the fact sheet from aiFacts(plan, config, outlooks) in ../text.ts: a
 *    numbers-only sheet with no customer data, no addresses and no people;
 *  - the list of town and package pairs that need a customer notice;
 *  - the fixed instructions and reply shape in ../ai-shared.ts.
 * Never the salt list, never a name, never anything read from the database.
 *
 * WHEN IT IS NOT USED: aiWords returns null, and never throws, when
 * ANTHROPIC_API_KEY is not set, the request fails or takes longer than
 * 20 seconds, the reply cannot be read, or the explanation fails the number
 * check. The caller then shows the rule-written words (explainPlan and
 * customerDrafts), so the product works the same with the AI off or down.
 *
 * WHAT IS LOGGED: one short line when something goes wrong. Never the API
 * key, never the prompt, never the reply.
 *
 * Server side only: keep this file out of client components.
 */

/** The model that writes the words, unless SCOUT_AI_MODEL names another. The same one the dispatch app's advisor uses. */
const PRIMARY_MODEL = "claude-fable-5-2";
/** Tried once, as a plain request, when the primary model's request is turned away. */
const BACKUP_MODEL = "claude-opus-5-5";
/**
 * Turns on the API's own fallback: if a safety filter declines the request on
 * the first model, the API runs it again on the model it recommends, inside
 * the same call. Sent as the `anthropic-beta` header with `fallbacks: "default"`.
 */
const FALLBACK_BETA = "server-side-fallback-2026-07-01";

const API_URL = "https://api.anthropic.com/v1/messages";
const API_VERSION = "2026-10-21";
/** Give up after this long, both tries together. The plan never waits on the AI. */
const TIMEOUT_MS = 20_000;

export type AiWords = { explanation: string; customer: { town: TownId; tier: Tier; text: string }[]; model: string };

type Answer = { ok: true; json: unknown } | { ok: false; status: number; problem: string };

/** One line in the server log. Callers pass only fixed words, status codes and error names: never the key, the prompt or the reply. */
function warn(line: string): void {
  const flat = line.replace(/\s+/g, " ").trim();
  console.warn(`Scout AI: ${flat.length > 300 ? `${flat.slice(0, 297)}...` : flat}`);
}

function field(v: unknown, key: string): unknown {
  return typeof v === "object" && v !== null ? (v as Record<string, unknown>)[key] : undefined;
}

/** The kind of error the API reports, e.g. "invalid_request_error". A fixed label, not content. */
function errorKind(json: unknown): string {
  const kind = field(field(json, "error"), "type");
  return typeof kind === "string" && /^[a-z_]{1,60}$/.test(kind) ? kind : "";
}

/** A short name for a thrown error: its network code when it has one, else its class name. Never its message. */
function errorName(err: unknown): string {
  const code = field(field(err, "cause"), "code");
  if (typeof code === "string") return code;
  const name = field(err, "name");
  return typeof name === "string" ? name : "unknown";
}

/**
 * One POST to the Messages API. `withFallback` adds the API's own safety
 * fallback (the beta header and `fallbacks: "default"`); a plain request
 * leaves both out. Throws only on a network failure or when the time is up.
 */
async function post(key: string, body: object, withFallback: boolean, signal: AbortSignal): Promise<Answer> {
  const headers: Record<string, string> = {
    "content-type": "application/json",
    "x-api-key": key,
    "anthropic-version": API_VERSION,
  };
  if (withFallback) headers["anthropic-beta"] = FALLBACK_BETA;
  const res = await fetch(API_URL, {
    method: "POST",
    headers,
    body: JSON.stringify(withFallback ? { ...body, fallbacks: "default" } : body),
    signal,
  });
  let json: unknown = null;
  try {
    json = await res.json();
  } catch (err) {
    if (signal.aborted) throw err;
  }
  if (res.ok) return { ok: true, json };
  const kind = errorKind(json);
  const id = res.headers.get("request-id");
  return { ok: false, status: res.status, problem: `HTTP ${res.status}${kind ? ` ${kind}` : ""}${id ? `, request ${id}` : ""}` };
}

/**
 * Asks the model, inside one 20 second limit. Returns the API's reply, or
 * null when there is none (and the reason is already in the log).
 *
 * The first try goes to `model` with the API's own safety fallback on. If
 * the API turns that request away for a reason that is not the key, there is
 * one more try as a plain request: on the backup model when the first try
 * used the built-in primary, or on the same model when SCOUT_AI_MODEL chose
 * it (an owner's choice of model is never swapped for another).
 */
async function ask(key: string, facts: string, wanted: NoticePair[], model: string): Promise<{ reply: unknown } | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const first = await post(key, buildAiRequest(facts, wanted, model).body, true, controller.signal);
    if (first.ok) return { reply: first.json };
    warn(`the request to ${model} was turned away (${first.problem})`);
    if (first.status === 401 || first.status === 403) return null;

    const second = model === PRIMARY_MODEL ? BACKUP_MODEL : model;
    const retry = await post(key, buildAiRequest(facts, wanted, second).body, false, controller.signal);
    if (retry.ok) return { reply: retry.json };
    warn(`the plain request to ${second} was turned away too (${retry.problem})`);
    return null;
  } catch (err) {
    warn(controller.signal.aborted ? `no reply inside ${TIMEOUT_MS / 1000} seconds` : `the request did not get through (${errorName(err)})`);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Why a reply could not be read, in fixed words. */
function unreadable(response: unknown): string {
  const stop = field(response, "stop_reason");
  if (stop === "max_tokens") return "the reply was cut off at the token limit";
  if (stop === "refusal") return "the model declined the request";
  return "the reply could not be read";
}

/**
 * The plan in the model's words: a plain-language explanation and customer
 * notices, each already through the number check. Null whenever the AI is
 * off, down, slow or wrong, and the caller then uses the rule-written words.
 * Never throws.
 *
 * `model` in the result is the model that actually wrote the words, which
 * can be a fallback model rather than the one asked for.
 */
export async function aiWords(a: { plan: Plan; config: Config; outlooks: Record<TownId, TownOutlook>; now: number }): Promise<AiWords | null> {
  const key = (process.env.ANTHROPIC_API_KEY ?? "").trim();
  if (!key) return null;
  try {
    const model = (process.env.SCOUT_AI_MODEL ?? "").trim() || PRIMARY_MODEL;
    const facts = aiFacts(a.plan, a.config, a.outlooks);
    // One notice for each town and package the rules wrote a draft for: the same list, so every AI notice has a rule-written one behind it.
    const wanted: NoticePair[] = customerDrafts(a.plan, a.config, a.now).map((d) => ({ town: d.town, tier: d.tier }));

    const asked = await ask(key, facts, wanted, model);
    if (!asked) return null;
    const response = asked.reply;

    const reply = parseAiReply(response);
    if (!reply) {
      warn(unreadable(response));
      return null;
    }

    const screened = screenAiReply(reply, wanted, (text) => checkAiText(noDashes(text), a.plan, a.config, a.outlooks));
    if (!screened.words) {
      const count = screened.problems.length;
      warn(`the explanation failed the number check and was not used (${count} ${count === 1 ? "problem" : "problems"})`);
      return null;
    }
    if (screened.dropped.length) warn(`customer notices left out, the rule-written drafts stand: ${screened.dropped.join("; ")}`);

    const served = field(response, "model");
    return { ...screened.words, model: typeof served === "string" && served ? served : model };
  } catch (err) {
    warn(`stopped before finishing (${errorName(err)})`);
    return null;
  }
}
