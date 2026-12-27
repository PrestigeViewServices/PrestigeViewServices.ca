/**
 * Writes styles/pvs-tokens.css from tokens/pvs-tokens.json.
 * Run: npx tsx scripts/gen-pvs-tokens.ts
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { renderTokensCss, type PvsTokens } from "../lib/pvs-tokens";

const root = process.cwd();
const tokens = JSON.parse(
  readFileSync(join(root, "tokens/pvs-tokens.json"), "utf8")
) as PvsTokens;
const target = join(root, "styles/pvs-tokens.css");
writeFileSync(target, renderTokensCss(tokens));
console.log(`Wrote ${target}`);
