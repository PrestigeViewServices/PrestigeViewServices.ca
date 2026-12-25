import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// The filled buttons (quote, snow plans, sign in) are the amber fill with a navy
// label. These checks keep that pair readable: WCAG AA asks for 4.5:1.

const css = readFileSync("app/globals.css", "utf8");

function token(name: string): [number, number, number] {
  const m = css.match(new RegExp(`--${name}:\\s*([\\d.]+)\\s+([\\d.]+)%\\s+([\\d.]+)%`));
  assert.ok(m, `--${name} is defined as "h s% l%" in app/globals.css`);
  return [Number(m[1]), Number(m[2]) / 100, Number(m[3]) / 100];
}

function luminance([h, s, l]: [number, number, number]): number {
  const a = s * Math.min(l, 1 - l);
  const channel = (n: number) => {
    const k = (n + h / 30) % 12;
    const v = l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(0) + 0.7152 * channel(8) + 0.0722 * channel(4);
}

function contrast(a: [number, number, number], b: [number, number, number]): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

test("the label on a filled button clears 4.5:1 against the fill", () => {
  const ratio = contrast(token("primary-foreground"), token("primary-fill"));
  assert.ok(ratio >= 4.5, `button label contrast is ${ratio.toFixed(2)}:1`);
});

test("grey supporting text clears 4.5:1 on the page and on a card", () => {
  for (const surface of ["background", "surface"]) {
    const ratio = contrast(token("muted-foreground"), token(surface));
    assert.ok(ratio >= 4.5, `muted text on --${surface} is ${ratio.toFixed(2)}:1`);
  }
});

test("a white label never sits on the amber fill", () => {
  // The fill is light, so white on it fails. The stylesheet turns the label navy
  // wherever a filled button asks for text-white.
  assert.match(css, /\.bg-primary\.text-white,\s*\n\.bg-gradient-primary\.text-white/);
  assert.ok(contrast([0, 0, 1], token("primary-fill")) < 4.5, "white on the fill would fail, which is why the rule exists");
});
