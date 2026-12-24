import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";
import { ipFromHeaders } from "../lib/rate-limit";

test("every Vercel cron also runs on Netlify, at the same times", () => {
  const { crons } = JSON.parse(readFileSync("vercel.json", "utf8")) as { crons: { path: string; schedule: string }[] };
  // An hourly "7 * * * *" is written out as 24 daily entries for Vercel's free plan.
  const expand = (s: string) => (/^\d+ \* /.test(s) ? Array.from({ length: 24 }, (_, h) => s.replace("*", String(h))) : [s]);
  const netlify = readdirSync("netlify/functions").flatMap((f) => {
    const src = readFileSync(`netlify/functions/${f}`, "utf8");
    const path = /runCron\("([^"]+)"\)/.exec(src)?.[1];
    const schedule = /schedule: "([^"]+)"/.exec(src)?.[1];
    assert.ok(path && schedule, f);
    return expand(schedule).map((s) => `${path} ${s}`);
  });
  assert.deepEqual(netlify.sort(), crons.map((c) => `${c.path} ${c.schedule}`).sort());
});

test("on Netlify a made-up x-real-ip does not change the visitor's address", () => {
  const h = new Headers({ "x-nf-client-connection-ip": "203.0.113.7", "x-real-ip": "1.1.1.1", "x-forwarded-for": "2.2.2.2" });
  assert.equal(ipFromHeaders(h, false), "203.0.113.7");
});

test("on Vercel the Netlify header is ignored", () => {
  const h = new Headers({ "x-nf-client-connection-ip": "1.1.1.1", "x-real-ip": "203.0.113.7" });
  assert.equal(ipFromHeaders(h, true), "203.0.113.7");
});

test("the Next.js adapter is always on, so the raw build folder is never served", () => {
  assert.match(readFileSync("netlify.toml", "utf8"), /^\[\[plugins\]\]\n  package = "@netlify\/plugin-nextjs"$/m);
});
