import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import React, { createElement } from "react";
import { renderToString } from "react-dom/server";
import { useHydratedReducedMotion } from "../components/ui/use-hydrated-reduced-motion";
import { ScrollProgress } from "../components/scroll-progress";

// The components are compiled here without Next, which adds this itself.
(globalThis as { React?: typeof React }).React = React;

/**
 * The server renders every page for motion, because it cannot know the
 * visitor's setting. A component that leaves part of itself out for "reduce
 * motion" on the browser's first render breaks the match (React error 418),
 * and one in the root layout breaks it on every page.
 */

const root = process.cwd();
const walk = (dir: string): string[] =>
  readdirSync(path.join(root, dir)).flatMap((name) => {
    const rel = path.join(dir, name);
    if (statSync(path.join(root, rel)).isDirectory()) return walk(rel);
    return /\.tsx$/.test(name) ? [rel] : [];
  });

test("the reduced motion answer starts as false, whatever the visitor's setting", () => {
  const Probe = () => createElement("i", null, String(useHydratedReducedMotion()));
  assert.equal(renderToString(createElement(Probe)), "<i>false</i>");
});

test("the server renders the scroll bar, so the browser's first render must too", () => {
  assert.match(renderToString(createElement(ScrollProgress)), /^<div[^>]*aria-hidden="true"/);
});

test("no component decides what to render from Framer's own reduced motion hook", () => {
  const offenders: string[] = [];
  for (const file of [...walk("components"), ...walk("app")]) {
    const text = readFileSync(path.join(root, file), "utf8");
    const name = /const (\w+) = useReducedMotion\(\)/.exec(text)?.[1];
    if (!name) continue;
    // "if (reduced) return null", "{!reduced && <...>}", "{reduced ? <...> : <...>}"
    const leavesOut = new RegExp(`if \\(!?${name}\\) return (?:null|<|\\()|\\{\\s*!?${name} (?:&&|\\?)\\s*\\(?\\s*(?:<|null)`);
    if (leavesOut.test(text)) offenders.push(file);
  }
  assert.deepEqual(offenders, [], "use useHydratedReducedMotion instead");
});

test("nothing sits straight between <main> and the page: PageSlot takes the pause while scripts load", () => {
  const layout = readFileSync(path.join(root, "app/layout.tsx"), "utf8");
  assert.match(layout, /<PageSlot>\{children\}<\/PageSlot>/, "see components/page-slot.tsx (React error 418)");
  assert.equal(layout.match(/\{children\}/g)?.length, 1);
  assert.match(readFileSync(path.join(root, "components/page-slot.tsx"), "utf8"), /^"use client";/, "only a browser component can take the pause");
  // Only a folder with its own error page has the fault, and only the root has one. A second one needs the same care.
  assert.deepEqual(walk("app").filter((f) => /(^|\/)error\.tsx$/.test(f)), ["app/error.tsx"]);
});
