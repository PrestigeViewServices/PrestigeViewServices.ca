/**
 * Turns tokens/pvs-tokens.json into CSS custom properties.
 *
 * The JSON file is shared, byte for byte, with the My PVS app. Both products
 * read the same names, so a colour or a timing changed there changes in both.
 * This module is pure (no file access): scripts/gen-pvs-tokens.ts writes the
 * stylesheet with it, and tests/pvs-tokens.test.ts checks the stylesheet
 * against it.
 *
 * Naming, every variable starts with `--pvs-`:
 *   color.navy.950        --pvs-navy-950
 *   color.sun.DEFAULT     --pvs-sun            (DEFAULT adds nothing)
 *   color.text.muted      --pvs-text-muted
 *   space.4               --pvs-space-4
 *   radius.md             --pvs-radius-md
 *   size.touchGlove       --pvs-size-touch-glove
 *   motion.feedback       --pvs-dur-feedback   (every time value is --pvs-dur-*)
 *   motion.easeOut        --pvs-ease-out       (every curve is --pvs-ease-*)
 *   type.family           --pvs-type-family
 */

export type TokenLeaf = string | number;
export type TokenTree = { [key: string]: TokenLeaf | TokenTree };

export type PvsTokens = {
  color: TokenTree;
  space: TokenTree;
  radius: TokenTree;
  size: TokenTree;
  motion: TokenTree;
  type: TokenTree;
};

/** camelCase to kebab-case: touchGlove becomes touch-glove. */
function kebab(key: string): string {
  return key.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase();
}

function walk(tree: TokenTree, prefix: string[], out: [string, string][]): void {
  for (const [key, value] of Object.entries(tree)) {
    const path = key === "DEFAULT" ? prefix : [...prefix, kebab(key)];
    if (typeof value === "object" && value !== null) {
      walk(value, path, out);
    } else {
      out.push([`--pvs-${path.join("-")}`, String(value)]);
    }
  }
}

/** The motion group: curves are `--pvs-ease-*`, everything else is `--pvs-dur-*`. */
function motionVars(motion: TokenTree, out: [string, string][]): void {
  for (const [key, value] of Object.entries(motion)) {
    if (typeof value === "object") continue;
    const name = kebab(key);
    out.push(
      name.startsWith("ease-")
        ? [`--pvs-${name}`, String(value)]
        : [`--pvs-dur-${name}`, String(value)]
    );
  }
}

/** Every token as a `[variable name, value]` pair, in file order. */
export function tokenCssVars(tokens: PvsTokens): [string, string][] {
  const out: [string, string][] = [];
  walk(tokens.color, [], out);
  walk(tokens.space, ["space"], out);
  walk(tokens.radius, ["radius"], out);
  walk(tokens.size, ["size"], out);
  motionVars(tokens.motion, out);
  walk(tokens.type, ["type"], out);
  return out;
}

/**
 * The same variables as a `:root` rule object, for Tailwind's addBase
 * (tailwind.config.ts). This is how they reach the site's stylesheet.
 */
export function tokenRootRule(tokens: PvsTokens): { ":root": Record<string, string> } {
  return { ":root": Object.fromEntries(tokenCssVars(tokens)) };
}

/**
 * The full text of styles/pvs-tokens.css: the same variables as a plain
 * stylesheet, for reading, for diffing against the app, and for anything
 * that is not built with Tailwind.
 */
export function renderTokensCss(tokens: PvsTokens): string {
  const lines = tokenCssVars(tokens).map(([name, value]) => `  ${name}: ${value};`);
  return [
    "/* GENERATED from tokens/pvs-tokens.json by scripts/gen-pvs-tokens.ts.",
    "   Do not edit by hand: change the JSON (in both repositories), then run",
    "   `npx tsx scripts/gen-pvs-tokens.ts`. Variables only, nothing here",
    "   changes how a page looks. */",
    ":root {",
    ...lines,
    "}",
    "",
  ].join("\n");
}

/** Milliseconds from a token such as "120ms". */
export function tokenMs(value: TokenLeaf | TokenTree | undefined): number {
  const n = Number.parseFloat(String(value));
  if (!Number.isFinite(n)) throw new Error(`Not a time token: ${String(value)}`);
  return n;
}
