import "./fixtures/crm-on";
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import {
  balanceCents, cleanBilling, DEFAULT_BILLING, dueDateFor, evenSplit, invoiceTotals, invoiceView, isOverdue, monthlyDates,
  overdueStep, parseDayList, parseMoney, splitPayment, statusAfterPayment,
} from "../lib/crm/invoice-shared";
import { verifyStripeSignature } from "../lib/crm/stripe";
import { checkHubToken, checkInvoiceToken, hubPath, invoicePath, parseSlug } from "../lib/crm/links";

test("invoice totals: HST 13% on taxable lines only, discounts allowed", () => {
  const t = invoiceTotals([
    { qtyHundredths: 100, unitPriceCents: 10000, taxable: true },
    { qtyHundredths: 200, unitPriceCents: 2500, taxable: false },
    { qtyHundredths: 100, unitPriceCents: -1000, taxable: true },
  ]);
  assert.equal(t.subtotalCents, 14000);
  assert.equal(t.taxCents, 1170); // 13% of (100.00 - 10.00)
  assert.equal(t.totalCents, 15170);
});

test("status follows what has been paid, and never moves a draft or void invoice", () => {
  assert.equal(statusAfterPayment({ status: "sent", totalCents: 1000 }, 0), "sent");
  assert.equal(statusAfterPayment({ status: "sent", totalCents: 1000 }, 400), "partial");
  assert.equal(statusAfterPayment({ status: "partial", totalCents: 1000 }, 1000), "paid");
  assert.equal(statusAfterPayment({ status: "paid", totalCents: 1000 }, 600), "partial");
  assert.equal(statusAfterPayment({ status: "draft", totalCents: 1000 }, 1000), "draft");
  assert.equal(statusAfterPayment({ status: "void", totalCents: 1000 }, 1000), "void");
});

test("a payment over the balance is split: the invoice takes what it is owed, the rest is credit", () => {
  assert.deepEqual(splitPayment(5000, 12000), { applied: 5000, credit: 0 });
  assert.deepEqual(splitPayment(15000, 12000), { applied: 12000, credit: 3000 });
  assert.deepEqual(splitPayment(5000, 0), { applied: 0, credit: 5000 });
  assert.deepEqual(splitPayment(5000, -200), { applied: 0, credit: 5000 });
});

test("overdue is worked out from the due date; drafts and void invoices owe nothing", () => {
  const inv = { status: "sent", dueDate: "2027-06-10", totalCents: 1000, paidCents: 0 };
  assert.equal(isOverdue(inv, "2027-06-10"), false); // due today is not late
  assert.equal(isOverdue(inv, "2027-06-11"), true);
  assert.equal(invoiceView(inv, "2027-06-11"), "overdue");
  assert.equal(invoiceView({ ...inv, status: "paid", paidCents: 1000 }, "2027-07-01"), "paid");
  assert.equal(balanceCents({ status: "draft", totalCents: 1000, paidCents: 0 }), 0);
  assert.equal(balanceCents({ status: "void", totalCents: 1000, paidCents: 0 }), 0);
  assert.equal(balanceCents({ status: "partial", totalCents: 1000, paidCents: 400 }), 600);
});

test("overdue reminders: the latest step reached, once each", () => {
  const steps = [3, 10, 21];
  assert.equal(overdueStep("2027-06-01", "2027-06-03", steps, []), null); // 2 days late
  assert.equal(overdueStep("2027-06-01", "2027-06-04", steps, []), 3);
  assert.equal(overdueStep("2027-06-01", "2027-06-04", steps, [3]), null);
  assert.equal(overdueStep("2027-06-01", "2027-06-12", steps, [3]), 10);
  // Switched on late: one reminder for where things stand, not a burst of three.
  assert.equal(overdueStep("2027-06-01", "2027-07-15", steps, []), 21);
  assert.equal(overdueStep("2027-06-01", "2027-07-15", steps, [21]), null);
});

test("due dates: residential on receipt, commercial net 14 by default", () => {
  assert.equal(dueDateFor("2027-06-10", "residential", DEFAULT_BILLING), "2027-06-10");
  assert.equal(dueDateFor("2027-06-25", "commercial", DEFAULT_BILLING), "2027-07-09");
});

test("billing settings are cleaned: bad values fall back, day lists are sorted and unique", () => {
  const s = cleanBilling({ residentialDays: -5, commercialDays: "30", overdueDays: [10, 3, 3, 500, "x"], startNumber: 5000 });
  assert.equal(s.residentialDays, DEFAULT_BILLING.residentialDays);
  assert.deepEqual(s.overdueDays, [3, 10]);
  assert.equal(s.startNumber, 5000);
  assert.deepEqual(parseDayList("7, 14 30"), [7, 14, 30]);
  assert.deepEqual(cleanBilling(null), DEFAULT_BILLING);
});

test("money entry: dollars to cents, junk refused", () => {
  assert.equal(parseMoney("12.50"), 1250);
  assert.equal(parseMoney("$1,250"), 125000);
  assert.equal(parseMoney("0.07"), 7);
  assert.equal(parseMoney("12.505"), null);
  assert.equal(parseMoney("-5"), null);
  assert.equal(parseMoney("abc"), null);
});

test("an even split never loses a cent, and monthly dates keep the day of the month", () => {
  const parts = evenSplit(100000, 3);
  assert.deepEqual(parts, [33334, 33333, 33333]);
  assert.equal(parts.reduce((a, b) => a + b, 0), 100000);
  assert.deepEqual(monthlyDates("2027-11-01", 3), ["2027-11-01", "2027-12-01", "2028-01-01"]);
  assert.deepEqual(evenSplit(100, 0), []);
});

test("Stripe signature: right secret and fresh time pass; anything else is refused", () => {
  const secret = "whsec_test_only_not_real";
  const body = '{"id":"evt_1","type":"payment_intent.succeeded"}';
  const t = 1_800_000_000;
  const sig = createHmac("sha256", secret).update(`${t}.${body}`).digest("hex");
  assert.equal(verifyStripeSignature(body, `t=${t},v1=${sig}`, secret, t + 10), true);
  assert.equal(verifyStripeSignature(body, `t=${t},v1=deadbeef,v1=${sig}`, secret, t + 10), true); // secret being rotated
  assert.equal(verifyStripeSignature(body + " ", `t=${t},v1=${sig}`, secret, t + 10), false); // body changed
  assert.equal(verifyStripeSignature(body, `t=${t},v1=${sig}`, "whsec_other", t + 10), false);
  assert.equal(verifyStripeSignature(body, `t=${t},v1=${sig}`, secret, t + 301), false); // replayed later
  assert.equal(verifyStripeSignature(body, `t=${t}`, secret, t), false);
  assert.equal(verifyStripeSignature(body, null, secret, t), false);
  assert.equal(verifyStripeSignature(body, `t=${t},v1=${sig}`, undefined, t), false); // not set up: refuse everything
});

test("pay and hub links: signed, tied to the record, and cancelled by a version bump", () => {
  process.env.CRM_LINK_SECRET = "test-only-link-secret-0123456789";
  const pay = invoicePath("cinv00000000000000001", 0)!;
  assert.match(pay, /^\/pay\/cinv00000000000000001-[A-Za-z0-9_-]{22}$/);
  const p = parseSlug(pay.replace("/pay/", ""))!;
  assert.equal(checkInvoiceToken(p.id, 0, p.token), true);
  assert.equal(checkInvoiceToken(p.id, 1, p.token), false); // void bumps the version
  assert.equal(checkInvoiceToken("cinv00000000000000999", 0, p.token), false);
  const hub = hubPath("ccus00000000000000001", 0)!;
  const h = parseSlug(hub.replace("/hub/", ""))!;
  assert.equal(checkHubToken(h.id, 0, h.token), true);
  assert.equal(checkHubToken(h.id, 1, h.token), false);
  // An invoice link never opens a hub, even for the same id.
  assert.equal(checkHubToken("cinv00000000000000001", 0, p.token), false);
});
