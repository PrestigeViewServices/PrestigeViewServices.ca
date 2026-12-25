import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";

/**
 * Every staff-only page, route and server action must check the sign-in
 * ITSELF, before it reads anything.
 *
 * Why a test: app/admin/layout.tsx shows the login screen to a signed-out
 * visitor, but a layout does not stop the page under it from running. Next.js
 * renders the page's own server component for every request, layout or not,
 * and its output travels in the response. A page that reads the database
 * without checking the sign-in therefore hands its data to anyone who asks.
 * This test walks the staff-only folders and fails when a new file forgets.
 *
 * The rule, for each page, route handler and server action:
 *   1. it has a recognised sign-in check as a statement of its own, and
 *   2. nothing before that check awaits anything or touches the database
 *      (reading the request itself, and the rate limiter, are fine).
 *
 * Recognised checks:
 *   await requireCrm(...) / await requireRole(...)         throws when signed out
 *   const x = await getCrmActor() | getSession() | getCrewSession(..)
 *   if (!x ...) return ...                                  the very next statement refuses
 *   if (!cronAuthorized(...)) return ...                    scheduled jobs (CRON_SECRET)
 *   await guard()                                           a helper in the same file whose
 *                                                           own first statement is one of the above
 *   try { <one of the above first> ... } catch { return }   the check may open a try block
 *
 * NOT recognised, on purpose: hasAdminSession() and getAdminSession(). They
 * only say "the cookie is validly signed". A cookie lasts 30 days, and a
 * sign-in removed in the meantime keeps a valid one. getSession() and the
 * helpers built on it ask the database as well.
 *
 * It reads the code, it does not run it, so it needs no database.
 */

const ROOT = process.cwd();

/** Folders where everything is for signed-in staff, crews or scheduled jobs unless listed below. */
const STAFF_ONLY = [
  "app/admin",
  "app/api/admin",
  "app/api/crm",
  "app/api/crew",
  "app/api/cron",
  "app/api/jobber",
  "app/api/dispatch",
  "app/crew",
  "app/portal",
];

/**
 * Files inside those folders that are MEANT to answer without a staff sign-in.
 * Each one says why. Adding a line here is a decision to make something
 * reachable by the public: do not add one to quiet this test.
 */
const PUBLIC_BY_DESIGN: Record<string, string> = {
  // --- How people sign in. They cannot require a session to create one.
  "app/admin/layout.tsx": "The admin shell. It IS the sign-in check for the frame: it shows the login screen when signed out. It reads nothing before that check (asserted separately below).",
  "app/api/admin/login/route.ts": "Dashboard sign-in and sign-out. Email and password, rate limited per connection and per email.",
  "app/api/admin/sso/route.ts": "Sign-in handed over from the PVS Dispatch app. Verifies the Dispatch session with Dispatch's own sign-in server.",
  "app/api/crew/login/route.ts": "Crew PIN sign-in. Rate limited per connection.",
  "app/api/crew/logout/route.ts": "Clears the crew cookie. Reads nothing.",
  "app/crew/layout.tsx": "Frame only (title and viewport). Reads nothing.",
  // --- Customer links. The customer proves who they are with the signed link they were sent, not a staff sign-in.
  "app/api/crm/hub/route.ts": "Customer hub (/hub). Signed customer link, rate limited.",
  "app/api/crm/pay/route.ts": "Customer invoice payment (/pay/[slug]). Signed customer link, rate limited.",
  "app/api/crm/quote/route.ts": "Customer approves or declines a quote (/q/[slug]). Signed customer link, rate limited.",
  "app/api/crm/request/route.ts": "The public request-a-quote form. Rate limited.",
  // --- Other services calling in. Each proves itself with its own signature.
  "app/api/crm/stripe/route.ts": "Stripe webhook. Verifies Stripe's signature on the raw body.",
  "app/api/crm/twilio/route.ts": "Twilio webhook for incoming texts. Verifies Twilio's signature.",
  "app/api/dispatch/scout/route.ts": "Scout inside the PVS Dispatch app. Verifies the caller's Dispatch session with Dispatch's own sign-in server on every request.",
};

/** Throw when the caller is signed out (or lacks the role). */
const THROWING = new Set(["requireCrm", "requireRole"]);
/** Return the session or null; the caller must refuse on the next line. */
const GETTERS = new Set(["getCrmActor", "getSession", "getCrewSession"]);
/** Plain yes/no checks used as `if (!check(...)) return`. */
const PREDICATES = new Set(["cronAuthorized"]);
/** Awaiting these before the check is fine: they read the request or count attempts, nothing else. */
const REQUEST_READS = new Set(["json", "formData", "text", "arrayBuffer"]);
const HARMLESS_CALLS = new Set(["cookies", "headers", "rateLimit"]);
const DB_NAMES = new Set(["db", "prisma"]);
const HTTP = new Set(["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"]);

function walk(dir: string, out: string[] = []): string[] {
  for (const e of readdirSync(join(ROOT, dir), { withFileTypes: true })) {
    const rel = `${dir}/${e.name}`;
    if (e.isDirectory()) walk(rel, out);
    else if (/\.tsx?$/.test(e.name)) out.push(rel);
  }
  return out;
}

type Fn = ts.FunctionDeclaration | ts.FunctionExpression | ts.ArrowFunction;
type Entry = { file: string; name: string; fn: Fn; mustGuard: boolean };

const isFn = (n: ts.Node | undefined): n is Fn => !!n && (ts.isFunctionDeclaration(n) || ts.isFunctionExpression(n) || ts.isArrowFunction(n));
const has = (n: ts.Node, kind: ts.SyntaxKind) => (ts.canHaveModifiers(n) ? ts.getModifiers(n) ?? [] : []).some((m) => m.kind === kind);
const isDirective = (s: ts.Statement | undefined, text: string) =>
  !!s && ts.isExpressionStatement(s) && ts.isStringLiteral(s.expression) && s.expression.text === text;
const calleeName = (n: ts.Expression): string | null => (ts.isCallExpression(n) && ts.isIdentifier(n.expression) ? n.expression.text : null);
const unwrap = (n: ts.Expression): ts.Expression => (ts.isParenthesizedExpression(n) ? unwrap(n.expression) : n);

/** Every function this file exposes to a request: the page, its route handlers, its server actions. */
function entries(file: string, sf: ts.SourceFile): { list: Entry[]; problems: string[] } {
  const list: Entry[] = [];
  const problems: string[] = [];
  const base = file.split("/").pop()!;
  const isPage = base === "page.tsx";
  const isLayout = base === "layout.tsx";
  const isRoute = base === "route.ts";
  const fileIsActions = isDirective(sf.statements[0], "use server");
  if (isDirective(sf.statements[0], "use client") && (isPage || isLayout)) return { list, problems };

  const top = new Map<string, Fn>();
  for (const s of sf.statements) {
    if (ts.isFunctionDeclaration(s) && s.name) top.set(s.name.text, s);
    if (ts.isVariableStatement(s)) for (const d of s.declarationList.declarations) if (ts.isIdentifier(d.name) && isFn(d.initializer)) top.set(d.name.text, d.initializer);
  }

  const wanted = (name: string, isDefault: boolean): boolean | null => {
    if (fileIsActions) return true;
    if (isRoute && HTTP.has(name)) return true;
    if (isPage && isDefault) return true;
    if (isLayout && isDefault) return false; // a frame: checked only if it reads something
    if ((isPage || isLayout) && name === "generateMetadata") return false;
    return null;
  };

  for (const s of sf.statements) {
    if (ts.isFunctionDeclaration(s) && has(s, ts.SyntaxKind.ExportKeyword)) {
      const isDefault = has(s, ts.SyntaxKind.DefaultKeyword);
      const name = s.name?.text ?? "default";
      const w = wanted(name, isDefault);
      if (w !== null) list.push({ file, name: isDefault ? "default export" : name, fn: s, mustGuard: w });
    } else if (ts.isVariableStatement(s) && has(s, ts.SyntaxKind.ExportKeyword)) {
      for (const d of s.declarationList.declarations) {
        if (!ts.isIdentifier(d.name)) continue;
        const w = wanted(d.name.text, false);
        if (w === null) continue;
        if (isFn(d.initializer)) list.push({ file, name: d.name.text, fn: d.initializer, mustGuard: w });
        else if (fileIsActions || isRoute) problems.push(`${file}: export "${d.name.text}" is not a plain function, so its sign-in check cannot be read. Write it as an async function.`);
      }
    } else if (ts.isExportAssignment(s) && (isPage || isLayout)) {
      const target = ts.isIdentifier(s.expression) ? top.get(s.expression.text) : isFn(s.expression) ? s.expression : undefined;
      if (target) list.push({ file, name: "default export", fn: target, mustGuard: isPage });
      else problems.push(`${file}: the default export is not a plain function, so its sign-in check cannot be read.`);
    } else if (ts.isExportDeclaration(s) && (isRoute || fileIsActions)) {
      problems.push(`${file}: re-exports ("export { ... }") hide the function from this check. Export the function where it is written.`);
    }
  }

  // Server actions written inside another function or a page ("use server" as the first line of the body).
  const visit = (n: ts.Node) => {
    if (isFn(n) && n.body && ts.isBlock(n.body) && isDirective(n.body.statements[0], "use server")) {
      const name = (ts.isFunctionDeclaration(n) || ts.isFunctionExpression(n)) && n.name ? n.name.text : "inline action";
      if (!list.some((e) => e.fn === n)) list.push({ file, name, fn: n, mustGuard: true });
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return { list, problems };
}

/** Does this statement read anything it should not before the sign-in check? Returns what, or null. */
function readsBeforeCheck(node: ts.Node, sf: ts.SourceFile): string | null {
  let found: string | null = null;
  const at = (n: ts.Node) => `line ${sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1}`;
  const harmlessAwait = (e: ts.Expression): boolean => {
    const x = unwrap(e);
    if (ts.isIdentifier(x)) return x.text === "params" || x.text === "searchParams";
    if (ts.isPropertyAccessExpression(x)) return x.name.text === "params" || x.name.text === "searchParams";
    if (ts.isCallExpression(x)) {
      const name = calleeName(x);
      if (name && HARMLESS_CALLS.has(name)) return true;
      if (ts.isPropertyAccessExpression(x.expression)) {
        // req.json(), request.formData(), and the same with .catch(() => null) on the end
        if (x.expression.name.text === "catch") return harmlessAwait(x.expression.expression);
        return REQUEST_READS.has(x.expression.name.text) && ts.isIdentifier(x.expression.expression) && /^(req|request)$/.test(x.expression.expression.text);
      }
    }
    return false;
  };
  const visit = (n: ts.Node) => {
    if (found) return;
    if (ts.isAwaitExpression(n) && !harmlessAwait(n.expression)) found = `awaits \`${n.expression.getText(sf).slice(0, 60)}\` (${at(n)})`;
    else if (ts.isForOfStatement(n) && n.awaitModifier) found = `"for await" (${at(n)})`;
    else if (ts.isPropertyAccessExpression(n) && ts.isIdentifier(n.expression) && DB_NAMES.has(n.expression.text)) found = `uses the database, \`${n.getText(sf).slice(0, 60)}\` (${at(n)})`;
    else if (ts.isCallExpression(n) && calleeName(n) === "fetch") found = `calls fetch (${at(n)})`;
    if (!found) ts.forEachChild(n, visit);
  };
  visit(node);
  return found;
}

/** Statements that always leave the function. */
function leaves(s: ts.Statement | undefined): boolean {
  if (!s) return false;
  if (ts.isReturnStatement(s) || ts.isThrowStatement(s)) return true;
  if (ts.isBlock(s)) return leaves(s.statements[s.statements.length - 1]);
  if (ts.isExpressionStatement(s)) return ["redirect", "notFound"].includes(calleeName(unwrap(s.expression)) ?? "");
  return false;
}

type Verdict = { ok: true } | { ok: false; why: string };
type Ctx = { sf: ts.SourceFile; local: Map<string, Fn>; seen: Set<Fn> };

/** A function of this same file that itself checks the sign-in first, such as `async function guard() { await requireRole(...) }`. */
function checkedHelper(name: string | null, ctx: Ctx): boolean {
  const target = name ? ctx.local.get(name) : undefined;
  if (!target || ctx.seen.has(target)) return false;
  const seen = new Set(ctx.seen).add(target);
  return check(target, { ...ctx, seen }, true).ok;
}

/** `await requireCrm()` alone, or as the value of `const actor = await requireCrm()`. A checked helper of this file counts too. */
function isThrowingCheck(s: ts.Statement, ctx: Ctx): boolean {
  const inner = (e: ts.Expression | undefined) => {
    if (!e || !ts.isAwaitExpression(e)) return false;
    const name = calleeName(e.expression);
    return THROWING.has(name ?? "") || checkedHelper(name, ctx);
  };
  if (ts.isExpressionStatement(s)) return inner(s.expression);
  if (ts.isVariableStatement(s)) return s.declarationList.declarations.length === 1 && inner(s.declarationList.declarations[0].initializer);
  return false;
}

/** True when the `if` test is certainly true for a signed-out caller (`who` is null, undefined or false). */
function refusesSignedOut(test: ts.Expression, who: string): boolean {
  const t = unwrap(test);
  if (ts.isPrefixUnaryExpression(t) && t.operator === ts.SyntaxKind.ExclamationToken) {
    const o = unwrap(t.operand);
    return ts.isIdentifier(o) && o.text === who;
  }
  if (ts.isBinaryExpression(t)) {
    if (t.operatorToken.kind === ts.SyntaxKind.BarBarToken) return refusesSignedOut(t.left, who);
    if (t.operatorToken.kind === ts.SyntaxKind.ExclamationEqualsEqualsToken) {
      const l = unwrap(t.left);
      // who?.kind !== "owner": undefined is never the wanted value
      return ts.isPropertyAccessExpression(l) && !!l.questionDotToken && ts.isIdentifier(l.expression) && l.expression.text === who && ts.isStringLiteral(unwrap(t.right));
    }
  }
  return false;
}

/**
 * Reads statements in order. "checked" as soon as one is a sign-in check, a
 * reason as soon as one reads something first, null when the list ends with
 * neither.
 */
function scan(body: readonly ts.Statement[], ctx: Ctx): Verdict | null {
  const { sf } = ctx;
  for (let i = 0; i < body.length; i++) {
    const s = body[i];
    if (isDirective(s, "use server")) continue;
    if (isThrowingCheck(s, ctx)) return { ok: true };
    // const actor = await getCrmActor();  if (!actor) return ...;
    if (ts.isVariableStatement(s) && s.declarationList.declarations.length === 1) {
      const d = s.declarationList.declarations[0];
      const init = d.initializer;
      if (ts.isIdentifier(d.name) && init && ts.isAwaitExpression(init) && GETTERS.has(calleeName(init.expression) ?? "")) {
        const next = body[i + 1];
        if (next && ts.isIfStatement(next) && refusesSignedOut(next.expression, d.name.text) && leaves(next.thenStatement)) return { ok: true };
        return { ok: false, why: `reads the session into \`${d.name.text}\` but the next statement does not refuse a signed-out caller` };
      }
    }
    // if (!cronAuthorized(...)) return ...
    if (ts.isIfStatement(s)) {
      const t = unwrap(s.expression);
      if (ts.isPrefixUnaryExpression(t) && t.operator === ts.SyntaxKind.ExclamationToken && PREDICATES.has(calleeName(unwrap(t.operand)) ?? "") && leaves(s.thenStatement)) return { ok: true };
    }
    // try { <check first> ... } catch { return ... }: the check may sit inside, as long as a failure there leaves the function.
    if (ts.isTryStatement(s) && s.catchClause && leaves(s.catchClause.block)) {
      const inner = scan(s.tryBlock.statements, ctx);
      if (inner) return inner;
      continue;
    }
    // return helper(...): fine when the helper in this file does the check first.
    if (ts.isReturnStatement(s) && s.expression) {
      const d = delegate(s.expression, ctx);
      if (d) return d;
    }
    const r = readsBeforeCheck(s, sf);
    if (r) return { ok: false, why: `${r} before any sign-in check` };
  }
  return null;
}

function check(fn: Fn, ctx: Ctx, mustGuard: boolean): Verdict {
  if (!fn.body) return { ok: false, why: "has no body" };
  if (!ts.isBlock(fn.body)) {
    // `() => expression`: there is no room for a check, so it may only hand over to a checked helper.
    const d = delegate(fn.body, ctx);
    if (d) return d;
    const r = readsBeforeCheck(fn.body, ctx.sf);
    return r || mustGuard ? { ok: false, why: r ? `${r} with no sign-in check` : "has no sign-in check" } : { ok: true };
  }
  return scan(fn.body.statements, ctx) ?? (mustGuard ? { ok: false, why: "has no sign-in check" } : { ok: true });
}

/** `helper(...)` or `await helper(...)` where `helper` is a function of this file that itself passes. */
function delegate(e: ts.Expression, ctx: Ctx): Verdict | null {
  let x = unwrap(e);
  if (ts.isAwaitExpression(x)) x = unwrap(x.expression);
  const name = calleeName(x);
  const target = name ? ctx.local.get(name) : undefined;
  if (!target || ctx.seen.has(target)) return null;
  const v = check(target, { ...ctx, seen: new Set(ctx.seen).add(target) }, true);
  return v.ok ? v : { ok: false, why: `hands over to ${name}(), which ${v.why}` };
}

function analyse(file: string, source = readFileSync(join(ROOT, file), "utf8")): { checked: number; failures: string[] } {
  const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const local = new Map<string, Fn>();
  for (const s of sf.statements) {
    if (ts.isFunctionDeclaration(s) && s.name) local.set(s.name.text, s);
    if (ts.isVariableStatement(s)) for (const d of s.declarationList.declarations) if (ts.isIdentifier(d.name) && isFn(d.initializer)) local.set(d.name.text, d.initializer);
  }
  const { list, problems } = entries(file, sf);
  const failures = [...problems];
  for (const e of list) {
    const v = check(e.fn, { sf, local, seen: new Set([e.fn]) }, e.mustGuard);
    if (!v.ok) failures.push(`${file}: ${e.name} ${v.why}`);
  }
  return { checked: list.length, failures };
}

const files = STAFF_ONLY.flatMap((d) => walk(d)).sort();

test("staff-only code: every page, route and action checks the sign-in before it reads anything", () => {
  const failures: string[] = [];
  let checked = 0;
  for (const file of files) {
    if (file in PUBLIC_BY_DESIGN) continue;
    const r = analyse(file);
    checked += r.checked;
    failures.push(...r.failures);
  }
  assert.deepEqual(failures, [], `\n\nThese run without checking the sign-in first. Put \`await requireCrm()\` (or \`await requireRole([...])\`) as the first statement:\n  ${failures.join("\n  ")}\n`);
  // If this number drops a lot, the walk stopped finding the code it is meant to protect.
  assert.ok(checked > 300, `only ${checked} pages, routes and actions were found`);
});

test("staff-only code: the list of public exceptions has no stale or stray lines", () => {
  for (const [file, why] of Object.entries(PUBLIC_BY_DESIGN)) {
    assert.ok(existsSync(join(ROOT, file)), `${file} is listed as public but no longer exists. Remove the line.`);
    assert.ok(STAFF_ONLY.some((d) => file.startsWith(`${d}/`)), `${file} is outside the folders this test walks`);
    assert.ok(why.length > 20, `${file} needs a reason`);
  }
});

test("staff-only code: the admin shell reads nothing until it has checked the sign-in", () => {
  // The shell is on the public list because it shows the login screen itself. Hold it to the same rule anyway.
  assert.deepEqual(analyse("app/admin/layout.tsx").failures, []);
});

test("staff-only code: there is no page that only works in the browser hiding in the admin", () => {
  // A "use client" page cannot check the sign-in on the server. None exist; keep it that way.
  const clientPages = files.filter((f) => /\/page\.tsx$/.test(f) && /^\s*["']use client["']/.test(readFileSync(join(ROOT, f), "utf8")));
  assert.deepEqual(clientPages, []);
});

// ---- The checker itself: it must catch the mistakes it exists for. ------------

const page = (body: string) => `export default async function P({ params }: { params: Promise<{ id: string }> }) {\n${body}\n}`;
const verdict = (file: string, src: string) => analyse(file, src).failures;

test("guard checker: catches the mistakes it exists for", () => {
  // No check at all (the original fault).
  assert.equal(verdict("app/admin/x/page.tsx", page(`const db = getDb(); const rows = await db.customer.findMany(); return null;`)).length, 1);
  // Reads the actor but never refuses.
  assert.equal(verdict("app/admin/x/page.tsx", page(`const actor = await getCrmActor(); const owner = actor?.kind === "owner"; const rows = await db.customer.findMany(); return null;`)).length, 1);
  // Check comes after the read.
  assert.equal(verdict("app/admin/x/page.tsx", page(`const rows = await load(); await requireCrm(); return null;`)).length, 1);
  // Check only on one branch.
  assert.equal(verdict("app/admin/x/page.tsx", page(`if (Math.random() > 0.5) { await requireCrm(); } return null;`)).length, 1);
  // "The cookie is validly signed" is not a sign-in check: a removed sign-in still has one.
  assert.equal(verdict("app/admin/x/page.tsx", page(`const ok = await hasAdminSession(); if (!ok) return null; const rows = await db.customer.findMany(); return null;`)).length, 1);
  assert.equal(verdict("app/api/admin/x/route.ts", `export async function GET() { const s = await getAdminSession(); if (!s) return no(); return yes(await db.lead.findMany()); }`).length, 1);
  // A page with nothing to read still needs the check: forms and menus are for staff too.
  assert.equal(verdict("app/admin/x/page.tsx", page(`return null;`)).length, 1);
  // Refusal that lets a signed-out caller through.
  assert.equal(verdict("app/api/admin/x/route.ts", `export async function GET() { const s = await getSession(); if (s && s.role === "x") return a(); return b(); }`).length, 1);
  // Route handler exported in a way the check cannot read.
  assert.equal(verdict("app/api/admin/x/route.ts", `const h = wrap(async () => null); export const GET = h;`).length, 1);
  // Server action in a "use server" file, and one written inside a page.
  assert.equal(verdict("app/admin/x/actions.ts", `"use server";\nexport async function save(fd: FormData) { await db.customer.deleteMany(); }`).length, 1);
  assert.equal(verdict("app/admin/x/page.tsx", page(`await requireCrm(); async function del() { "use server"; await db.customer.deleteMany(); } return null;`)).length, 1);
});

test("guard checker: accepts each recognised way of checking", () => {
  const ok = (file: string, src: string) => assert.deepEqual(verdict(file, src), [], src);
  ok("app/admin/x/page.tsx", page(`await requireCrm(); const rows = await db.customer.findMany(); return null;`));
  ok("app/admin/x/page.tsx", page(`const { id } = await params; const actor = await requireCrm("owner"); return null;`));
  ok("app/admin/x/page.tsx", page(`const s = await requireRole(["admin"]); return null;`));
  ok("app/admin/x/page.tsx", page(`const db = getDb(); if (!db) return null; const actor = await getCrmActor(); if (actor?.kind !== "owner") return null; return null;`));
  ok("app/api/admin/x/route.ts", `export async function GET() { const s = await getSession(); if (!s || !can(s.role)) return no(); return yes(await db.lead.findMany()); }`);
  ok("app/api/admin/x/route.ts", `export async function POST() { try { await requireRole(["admin"]); } catch { return no(); } return yes(); }`);
  ok("app/api/cron/x/route.ts", `export async function GET(req: Request) { if (!cronAuthorized(req.headers.get("authorization"))) { return no(); } return yes(await run()); }`);
  ok("app/api/crew/x/route.ts", `export async function POST(req: Request) { const db = getDb(); if (!db) return no(); const body = await req.json().catch(() => null); const crew = await getCrewSession(db); if (!crew) return no(); return yes(); }`);
  ok("app/admin/x/actions.ts", `"use server";\nasync function step(fd: FormData, run: () => Promise<string>) { try { await requireCrm(); return await run(); } catch (e) { return fail(e); } }\nexport async function a(fd: FormData) { return step(fd, async () => "x"); }`);
  // A helper in the same file that checks first, used by the actions written inside a page.
  ok("app/admin/x/page.tsx", `async function guard() { await requireRole("ultimate_admin"); }\n` + page(`await requireRole("ultimate_admin"); async function del(fd: FormData) { "use server"; await guard(); await db.customer.deleteMany(); } return null;`));
  // A layout that only frames its pages needs no check; one that reads does.
  ok("app/admin/x/layout.tsx", `export default function L({ children }: { children: React.ReactNode }) { return children; }`);
  assert.equal(verdict("app/admin/x/layout.tsx", `export default async function L({ children }: { children: React.ReactNode }) { const n = await count(); return children; }`).length, 1);
});
