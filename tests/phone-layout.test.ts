import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AuroraLeadForm } from "../components/AuroraLeadForm";
import { siteConfig } from "../lib/site";
import { formatPhone } from "../lib/utils";

// The site's tsconfig leaves JSX for Next to compile, so under tsx a component's
// JSX becomes React.createElement and needs React in scope to render here.
(globalThis as { React?: typeof React }).React = React;

const source = (...path: string[]) => readFileSync(join(process.cwd(), ...path), "utf8");

/** The class list of the first tag in `src` that matches `open`, as a set of classes. */
function classesOf(src: string, open: RegExp): Set<string> {
  const tag = src.match(open);
  assert.ok(tag, `no tag matches ${open}`);
  const cls = tag[0].match(/className="([^"]*)"/);
  assert.ok(cls, `the tag matching ${open} has no className`);
  return new Set(cls[1].split(/\s+/));
}

const header = source("components", "header.tsx");
const telHref = `tel:${formatPhone(siteConfig.phone)}`;

test("phone menu: the panel is as tall as the visible screen and its link list scrolls inside it", () => {
  // Found on a phone: 1637px of links in an 844px panel that could not scroll,
  // so everything from Service Areas down (Get Quote and the phone number
  // included) was out of reach.
  const panel = classesOf(header, /<SheetContent[^>]*>/);
  assert.ok(panel.has("h-dvh"), "the panel must be bounded by the dynamic viewport height");
  assert.ok(panel.has("flex") && panel.has("flex-col"), "header above, scrolling list below");

  const list = classesOf(header, /<div className="[^"]*overflow-y-auto[^"]*">\s*<p[^>]*>\s*Get a Quote/);
  for (const c of ["min-h-0", "flex-1", "overflow-y-auto", "overscroll-contain"]) {
    assert.ok(list.has(c), `the link list needs ${c}`);
  }
});

test("phone menu: nothing was dropped from it", () => {
  for (const label of ["Service Areas", "Our Work", "FAQ", "Reviews", "Careers", "About", "Contact", "Admin Dashboard"]) {
    assert.ok(header.includes(`label: "${label}"`), `${label} left the menu`);
  }
});

test("laptop menu: the Explore dropdown is capped to the space under the header and scrolls", () => {
  const menu = classesOf(header, /<DropdownMenuContent[^>]*>/);
  assert.ok(menu.has("max-h-[var(--radix-dropdown-menu-content-available-height)]"));
  assert.ok(menu.has("overflow-y-auto"));
});

test("phone header: Call and Get Quote are 44px tall", () => {
  assert.ok(classesOf(header, /<Button[^>]*aria-label="Call us"[^>]*>/).has("h-11"));
  assert.ok(classesOf(header, /<Button[^>]*>\s*<Link href="\/quote">Get Quote/).has("h-11"));
});

test("quote form: a call-us line with a tappable number shows until the form reports in", () => {
  const html = renderToStaticMarkup(React.createElement(AuroraLeadForm));
  assert.ok(html.includes("Form not loading? Call us and we will take your request by phone."));
  assert.equal(telHref, "tel:+16133345858");
  assert.ok(html.includes(`href="${telHref}"`), "the fallback number must be a tel: link");
  assert.ok(html.includes(siteConfig.phoneDisplay));
  // The form itself is still there, at its signed address, untouched.
  assert.match(html, /<iframe[^>]*src="https:\/\/aurorasuite\.ca\/lead-form\/114\?signature=[0-9a-f]{64}"/);
  // The fallback is laid over the box, never in the flow, so the form loading shifts nothing.
  assert.match(html, /<div class="[^"]*\babsolute\b[^"]*">\s*<p[^>]*>Form not loading\?/);
  // Hidden for the first seconds, so a form that loads normally never flashes it.
  assert.match(html, /<div class="form-fallback /);
  const css = readFileSync("app/globals.css", "utf8");
  assert.match(css, /\.form-fallback \{[^}]*visibility: hidden;[^}]*animation: form-fallback-in [\d.]+s ease 4s forwards;/);
});

test("winter packages: the comparison table's scroll box contains its hidden labels", () => {
  // Without `relative` the sr-only "Included" labels are positioned against the
  // page, escape the scroll box and make the whole page 601px wide on a phone.
  const page = source("app", "winter-packages", "page.tsx");
  const box = classesOf(page, /<div className="[^"]*overflow-x-auto[^"]*">\s*<table/);
  assert.ok(box.has("relative"));
});

test("phone numbers on the public pages are tel: links", () => {
  const pages = [
    ["app", "faq", "page.tsx"],
    ["app", "refer", "page.tsx"],
    ["app", "giveaway-entry", "page.tsx"],
    ["app", "giveaway-rules", "page.tsx"],
    ["app", "account", "page.tsx"],
    ["app", "account", "layout.tsx"],
  ];
  for (const path of pages) {
    const src = source(...path);
    const name = path.join("/");
    assert.ok(!/\(613\)/.test(src), `${name} has the number typed in by hand`);
    const shown = [...src.matchAll(/\{siteConfig\.phoneDisplay\}/g)];
    assert.ok(shown.length > 0, `${name} no longer shows the number`);
    for (const m of shown) {
      const before = src.slice(Math.max(0, m.index - 220), m.index);
      const lastOpen = before.lastIndexOf("<a");
      assert.ok(
        lastOpen > before.lastIndexOf("</a>") && before.slice(lastOpen).includes("href={`tel:${formatPhone(siteConfig.phone)}`}"),
        `${name} shows the number outside a tel: link`,
      );
    }
  }
});
