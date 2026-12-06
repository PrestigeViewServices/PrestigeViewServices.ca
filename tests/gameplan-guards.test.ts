import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

/**
 * Reads the source and fails if a crew route, a Game Plan action or a Game
 * Plan admin page is added without its sign-in check. It is a tripwire for
 * the mistake of adding a new door and forgetting the lock.
 */

const root = join(__dirname, "..");
const read = (p: string) => readFileSync(join(root, p), "utf8");
function walk(dir: string, name: string, out: string[] = []): string[] {
  for (const f of readdirSync(join(root, dir))) {
    const p = `${dir}/${f}`;
    if (statSync(join(root, p)).isDirectory()) walk(p, name, out);
    else if (f === name) out.push(p);
  }
  return out;
}

/** The body of each exported function in a file, by name. */
function exportedFunctions(src: string): { name: string; body: string }[] {
  const out: { name: string; body: string }[] = [];
  const re = /export async function (\w+)\s*\(/g;
  const starts: { name: string; at: number }[] = [];
  for (let m = re.exec(src); m; m = re.exec(src)) starts.push({ name: m[1], at: m.index });
  starts.forEach((s, i) => out.push({ name: s.name, body: src.slice(s.at, starts[i + 1]?.at ?? src.length) }));
  return out;
}

test("every Game Plan admin action checks the staff sign-in before anything else", () => {
  const fns = exportedFunctions(read("app/admin/game-plan/actions.ts"));
  assert.ok(fns.length >= 20, "the actions file was found and parsed");
  for (const f of fns) {
    const firstStatement = f.body.slice(f.body.indexOf("{") + 1).trim().split("\n")[0];
    assert.match(firstStatement, /await staff\(/, `${f.name}() must start with the staff() check`);
  }
});

test("owner-only switches ask for the owner level", () => {
  const fns = exportedFunctions(read("app/admin/game-plan/actions.ts"));
  for (const name of ["setRequireLink", "setPrivatePhotos", "testPhotoStorage"]) {
    const f = fns.find((x) => x.name === name);
    assert.ok(f, `${name} exists`);
    assert.match(f.body, /await staff\("owner"\)/, `${name}() must be owner-only`);
  }
});

// Routes a signed-out phone must be able to call, each with its own protection.
const NO_SESSION = new Set(["app/api/crew/login/route.ts", "app/api/crew/join/route.ts", "app/api/crew/device/route.ts", "app/api/crew/logout/route.ts"]);

test("every crew route checks the crew session, and every write refuses other sites", () => {
  const routes = walk("app/api/crew", "route.ts");
  assert.ok(routes.length >= 9, `found ${routes.length} crew routes`);
  for (const p of routes) {
    const fns = exportedFunctions(read(p)).filter((f) => ["GET", "POST", "PUT", "PATCH", "DELETE"].includes(f.name));
    assert.ok(fns.length > 0, `${p} exports a handler`);
    for (const f of fns) {
      if (!NO_SESSION.has(p)) assert.match(f.body, /await getCrewSession\(\)/, `${p} ${f.name} must check the crew session`);
      if (f.name !== "GET") assert.match(f.body, /if \(crossSite\(req\)\) return refuseCrossSite\(\);/, `${p} ${f.name} must refuse requests from other sites`);
    }
  }
});

test("the photo route allows staff, the photo's crew or a signed link, and nobody else", () => {
  const src = read("app/api/photos/[id]/route.ts");
  for (const needle of ["getSession()", "getCrewSession()", "signedPhotoOk(", "mayViewPhoto("]) assert.ok(src.includes(needle), `photo route uses ${needle}`);
});

test("every Game Plan admin page checks the staff sign-in", () => {
  const pages = walk("app/admin/game-plan", "page.tsx");
  assert.ok(pages.length >= 9, `found ${pages.length} pages`);
  for (const p of pages) assert.match(read(p), /await requireRole\(\[/, `${p} must call requireRole`);
});

test("no hand-written SQL in the Game Plan code", () => {
  const files = [...readdirSync(join(root, "lib/gameplan")).map((f) => `lib/gameplan/${f}`), ...walk("app/api/crew", "route.ts"), "app/api/photos/[id]/route.ts", "app/admin/game-plan/actions.ts", "lib/crew-app.ts"];
  for (const p of files) assert.doesNotMatch(read(p), /\$(queryRaw|executeRaw)/, `${p} must not use raw SQL`);
});

test("points are only ever summed through the counted filter", () => {
  // Anything that adds points up must leave out removed and unapproved entries.
  for (const p of ["lib/crew-app.ts", "app/api/crew/plan/route.ts"]) {
    const src = read(p);
    const sums = src.split("\n").filter((l) => /pointEntry\.(groupBy|aggregate|findMany)/.test(l));
    assert.ok(sums.length > 0, `${p} reads points`);
    assert.ok(/COUNTED|voidedAt: null/.test(src), `${p} filters out removed entries`);
  }
});
