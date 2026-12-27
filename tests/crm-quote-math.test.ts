import "./fixtures/crm-on";
import { test } from "node:test";
import assert from "node:assert/strict";
import { lineTotalCents, packageTotals, packagesIn, parseMoney, parsePercent, parseQty, quoteTotals, type MathLine } from "../lib/crm/quote-math";
import { cleanFollowUps, followUpDue, isExpired, parseFollowUpDays, quoteInputSchema } from "../lib/crm/quote-shared";

const line = (o: Partial<MathLine> & { unitPriceCents: number }): MathLine => ({ qtyHundredths: 100, taxable: true, kind: "item", ...o });
const none = { discountKind: "none", discountValue: 0, depositKind: "none", depositValue: 0 };

test("HST is 13% of the taxable lines, rounded once for the whole quote", () => {
  // Three lines at $0.33: per-line rounding would give 3 x $0.04 = $0.12. Once per document gives $0.13.
  const t = quoteTotals([line({ unitPriceCents: 33 }), line({ unitPriceCents: 33 }), line({ unitPriceCents: 33 })], none);
  assert.equal(t.subtotalCents, 99);
  assert.equal(t.taxCents, 13);
  assert.equal(t.totalCents, 112);
});

test("non-taxable lines carry no HST", () => {
  const t = quoteTotals([line({ unitPriceCents: 10_000 }), line({ unitPriceCents: 5_000, taxable: false })], none);
  assert.equal(t.subtotalCents, 15_000);
  assert.equal(t.taxCents, 1_300);
  assert.equal(t.totalCents, 16_300);
});

test("quantities are hundredths: 1.5 hours at $60", () => {
  assert.equal(lineTotalCents({ qtyHundredths: 150, unitPriceCents: 6_000 }), 9_000);
  assert.equal(lineTotalCents({ qtyHundredths: 33, unitPriceCents: 1_000 }), 330);
});

test("a percent discount comes off before tax", () => {
  const t = quoteTotals([line({ unitPriceCents: 20_000 })], { ...none, discountKind: "percent", discountValue: 1_000 });
  assert.equal(t.discountCents, 2_000);
  assert.equal(t.taxCents, 2_340);
  assert.equal(t.totalCents, 20_340);
});

test("a discount is shared between taxable and non-taxable lines in proportion", () => {
  const t = quoteTotals([line({ unitPriceCents: 10_000 }), line({ unitPriceCents: 10_000, taxable: false })], { ...none, discountKind: "amount", discountValue: 2_000 });
  assert.equal(t.taxableCents, 9_000);
  assert.equal(t.taxCents, 1_170);
  assert.equal(t.totalCents, 20_000 - 2_000 + 1_170);
});

test("a discount can never exceed the subtotal", () => {
  const t = quoteTotals([line({ unitPriceCents: 5_000 })], { ...none, discountKind: "amount", discountValue: 99_999 });
  assert.equal(t.discountCents, 5_000);
  assert.equal(t.totalCents, 0);
  assert.equal(t.taxCents, 0);
});

test("optional add-ons count only when ticked", () => {
  const lines = [line({ unitPriceCents: 10_000 }), line({ unitPriceCents: 4_000, kind: "optional", selected: false })];
  assert.equal(quoteTotals(lines, none).subtotalCents, 10_000);
  lines[1].selected = true;
  assert.equal(quoteTotals(lines, none).subtotalCents, 14_000);
});

test("package lines count only for the package that was picked", () => {
  const lines = [
    line({ unitPriceCents: 5_000 }),
    line({ unitPriceCents: 10_000, kind: "package", packageKey: "good" }),
    line({ unitPriceCents: 16_000, kind: "package", packageKey: "better" }),
    line({ unitPriceCents: 22_000, kind: "package", packageKey: "best" }),
  ];
  assert.deepEqual(packagesIn(lines), ["good", "better", "best"]);
  assert.equal(quoteTotals(lines, none).subtotalCents, 5_000, "nothing picked yet: only the always-included line");
  assert.equal(quoteTotals(lines, { ...none, selectedPackage: "better" }).subtotalCents, 21_000);
  const all = packageTotals(lines, none);
  assert.equal(all.good?.totalCents, Math.round(15_000 * 1.13));
  assert.equal(all.best?.totalCents, Math.round(27_000 * 1.13));
});

test("a percent deposit is a percent of the total including HST", () => {
  const t = quoteTotals([line({ unitPriceCents: 100_000 })], { ...none, depositKind: "percent", depositValue: 2_500 });
  assert.equal(t.totalCents, 113_000);
  assert.equal(t.depositCents, 28_250);
  const fixed = quoteTotals([line({ unitPriceCents: 100_000 })], { ...none, depositKind: "amount", depositValue: 999_999_999 });
  assert.equal(fixed.depositCents, 113_000, "a fixed deposit is capped at the total");
});

test("margin is revenue after discount less cost, for included lines only", () => {
  const t = quoteTotals(
    [line({ unitPriceCents: 10_000, unitCostCents: 4_000 }), line({ unitPriceCents: 5_000, unitCostCents: 5_000, kind: "optional" })],
    { ...none, discountKind: "amount", discountValue: 1_000 }
  );
  assert.equal(t.costCents, 4_000);
  assert.equal(t.marginCents, 5_000);
});

test("reading what people type", () => {
  assert.equal(parseMoney("$1,250.50"), 125_050);
  assert.equal(parseMoney("45"), 4_500);
  assert.equal(parseMoney("-5"), null);
  assert.equal(parseMoney("abc"), null);
  assert.equal(parseMoney(""), null);
  assert.equal(parseQty("1.5"), 150);
  assert.equal(parseQty("0"), null);
  assert.equal(parsePercent("12.5%"), 1_250);
  assert.equal(parsePercent("101"), null);
});

test("a package line must say which package", () => {
  const base = { title: "Spring cleanup", lines: [{ name: "Cleanup", qtyHundredths: 100, unitPriceCents: 100, kind: "package" }] };
  assert.equal(quoteInputSchema.safeParse(base).success, false);
  assert.equal(quoteInputSchema.safeParse({ ...base, lines: [{ ...base.lines[0], packageKey: "good" }] }).success, true);
});

test("expiry is judged on the Toronto calendar day", () => {
  // 11:30 p.m. Toronto on Dec 10 is already Dec 11 in UTC. The quote is still valid.
  assert.equal(isExpired("2026-12-10", new Date("2026-12-11T04:30:00Z")), false);
  assert.equal(isExpired("2026-12-10", new Date("2026-12-11T05:30:00Z")), true);
  assert.equal(isExpired(null), false);
});

test("follow-ups: only while waiting on the client, in order, and never past the last one", () => {
  const s = { on: true, days: [3, 7, 14], email: true, sms: true };
  const sentAt = new Date("2026-12-01T15:00:00Z");
  const q = { status: "sent", sentAt, followUpsOn: true, followUpCount: 0, validUntil: null };
  const after = (d: number) => new Date(sentAt.getTime() + d * 86_400_000 + 60_000);
  assert.equal(followUpDue(q, s, after(2)), null, "too early");
  assert.equal(followUpDue(q, s, after(3)), 0);
  assert.equal(followUpDue({ ...q, followUpCount: 1 }, s, after(3)), null, "second one waits for day 7");
  assert.equal(followUpDue({ ...q, followUpCount: 1, status: "viewed" }, s, after(7)), 1);
  assert.equal(followUpDue({ ...q, followUpCount: 3 }, s, after(60)), null, "all three done");
  assert.equal(followUpDue({ ...q, status: "approved" }, s, after(9)), null);
  assert.equal(followUpDue({ ...q, status: "changes_requested" }, s, after(9)), null);
  assert.equal(followUpDue({ ...q, followUpsOn: false }, s, after(9)), null);
  assert.equal(followUpDue({ ...q, validUntil: "2026-12-02" }, s, after(9)), null, "expired quotes are left alone");
  assert.equal(followUpDue(q, { ...s, on: false }, after(9)), null, "the automation is off by default");
});

test("follow-up settings are cleaned and default to off", () => {
  assert.deepEqual(parseFollowUpDays("7, 3, 3, 0, 200, x, 14"), [3, 7, 14]);
  assert.equal(cleanFollowUps(undefined).on, false);
  assert.deepEqual(cleanFollowUps({ on: true, days: [] }).days, [3, 7, 14]);
  assert.equal(cleanFollowUps({ on: "yes" }).on, false, "only a real true switches it on");
});
