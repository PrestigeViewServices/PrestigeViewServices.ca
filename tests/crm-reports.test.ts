import "./fixtures/crm-on";
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  aging, changePct, cleanSpend, crewHours, leadSources, monthsBetween, NO_SOURCE, perClient, periodFor, quoteStats, recurring, revenue, revenueByMonth,
  serviceGaps, spendIn, visitsPerMonth, type ClientRow, type InvoiceRow, type QuoteRow,
} from "../lib/crm/reports";

const inv = (client: string, date: string, subtotal: number, balance = 0, dueDate: string | null = null): InvoiceRow => ({
  client, date, dueDate, subtotalCents: subtotal, totalCents: Math.round(subtotal * 1.13), balanceCents: balance,
});

test("periods: a running period ends today and is compared with the same days of the one before", () => {
  const month = periodFor("month", "2026-12-04");
  assert.deepEqual([month.from, month.to, month.prevFrom, month.prevTo], ["2026-12-01", "2026-12-04", "2026-11-01", "2026-11-04"]);
  assert.deepEqual(month.months, ["2026-12"]);

  const quarter = periodFor("quarter", "2026-12-04");
  assert.deepEqual([quarter.from, quarter.to, quarter.prevFrom, quarter.prevTo], ["2026-10-01", "2026-12-04", "2026-07-01", "2026-09-04"]);

  const ytd = periodFor("ytd", "2026-12-04");
  assert.deepEqual([ytd.from, ytd.to, ytd.prevFrom, ytd.prevTo], ["2026-01-01", "2026-12-04", "2025-01-01", "2025-12-04"]);
  assert.equal(ytd.months.length, 12);
});

test("periods: finished periods are whole, and month ends are respected across years", () => {
  const last = periodFor("last_month", "2027-01-15");
  assert.deepEqual([last.from, last.to, last.prevFrom, last.prevTo], ["2026-12-01", "2026-12-31", "2026-11-01", "2026-11-30"]);

  const year = periodFor("last_year", "2027-03-10");
  assert.deepEqual([year.from, year.to, year.prevFrom, year.prevTo], ["2026-01-01", "2026-12-31", "2025-01-01", "2025-12-31"]);

  // The 31st has no twin in February: compare with the last day that exists.
  const march = periodFor("month", "2027-03-31");
  assert.equal(march.prevTo, "2027-02-28");

  const rolling = periodFor("last12", "2026-12-04");
  assert.deepEqual([rolling.from, rolling.to, rolling.prevFrom, rolling.prevTo], ["2026-01-01", "2026-12-04", "2025-01-01", "2025-12-04"]);
  assert.equal(rolling.months.length, 12);
  assert.equal(periodFor("last12", "2026-03-15").from, "2025-04-01");
});

test("months between two days, both ends included", () => {
  assert.deepEqual(monthsBetween("2026-11-15", "2027-02-01"), ["2026-11", "2026-12", "2027-01", "2027-02"]);
  assert.deepEqual(monthsBetween("2026-06-01", "2026-06-30"), ["2026-06"]);
});

test("revenue is counted before tax, by invoice date, against the period before", () => {
  const rows = [inv("a", "2026-12-02", 10000), inv("b", "2026-12-04", 20000), inv("a", "2026-11-03", 15000), inv("c", "2026-11-20", 99999), inv("d", "2026-12-05", 5000)];
  const r = revenue(rows, periodFor("month", "2026-12-04"));
  assert.equal(r.invoicedCents, 30000);
  assert.equal(r.count, 2);
  assert.equal(r.avgCents, 15000);
  assert.equal(r.prevCents, 15000); // Nov 1 to 4 only
  assert.equal(r.changePct, 100);
  assert.equal(changePct(500, 0), null); // nothing to compare with is not "up 100%"
  assert.equal(changePct(50, 100), -50);
});

test("revenue by month fills empty months with zero and ignores undated rows", () => {
  const rows = [inv("a", "2026-10-02", 1000), inv("a", "2026-12-02", 3000), inv("b", "2026-12-30", 500), { ...inv("c", "2026-12-01", 700), date: null }];
  assert.deepEqual(revenueByMonth(rows, ["2026-10", "2026-11", "2026-12"]), [{ month: "2026-10", cents: 1000 }, { month: "2026-11", cents: 0 }, { month: "2026-12", cents: 3500 }]);
});

test("receivables are aged from the due date; paid invoices are left out", () => {
  const today = "2026-12-04";
  const a = aging([
    inv("a", "2026-12-01", 10000, 11300, "2026-12-15"), // not due
    inv("b", "2026-11-01", 10000, 5000, "2026-11-20"), // 14 days late
    inv("c", "2026-10-01", 10000, 2000, "2026-10-20"), // 45 days late
    inv("d", "2026-08-01", 10000, 1000, "2026-08-15"), // well over 60
    inv("e", "2026-11-01", 10000, 0, "2026-11-05"), // paid
    inv("f", "2026-12-04", 10000, 700, null), // no due date: falls back to the invoice date, due today
  ], today);
  assert.equal(a.totalCents, 20000);
  assert.equal(a.count, 5);
  assert.equal(a.overdueCents, 8000);
  assert.deepEqual(a.buckets.map((b) => [b.cents, b.count]), [[12000, 2], [5000, 1], [2000, 1], [1000, 1]]);
});

test("revenue per client: average, ranking and how much rides on the top five", () => {
  const p = periodFor("ytd", "2026-12-04");
  const rows = [inv("a", "2026-03-01", 50000), inv("a", "2026-06-01", 50000), inv("b", "2026-04-01", 60000), inv("c", "2026-05-01", 40000), inv("z", "2025-05-01", 999999)];
  const r = perClient(rows, p);
  assert.equal(r.clients, 3);
  assert.equal(r.avgCents, 66667);
  assert.deepEqual(r.top.map((t) => [t.client, t.cents, t.invoices, t.sharePct]), [["a", 100000, 2, 50], ["b", 60000, 1, 30], ["c", 40000, 1, 20]]);
  assert.equal(r.topSharePct, 100);
  assert.equal(perClient([], p).avgCents, 0);
});

test("quote win rate counts quotes sent in the period, won or not yet decided", () => {
  const q = (sentOn: string, outcome: QuoteRow["outcome"], value = 10000): QuoteRow => ({ client: "a", sentOn, outcome, valueCents: value });
  const s = quoteStats([q("2026-12-01", "won", 30000), q("2026-12-02", "lost"), q("2026-12-03", "open"), q("2026-12-04", "won", 20000), q("2026-11-02", "won"), q("2026-11-03", "lost"), q("2026-11-04", "lost"), q("2026-11-04", "open")], periodFor("month", "2026-12-04"));
  assert.deepEqual([s.sent, s.won, s.lost, s.open], [4, 2, 1, 1]);
  assert.equal(s.winPct, 50);
  assert.equal(s.wonCents, 50000);
  assert.equal(s.sentCents, 70000);
  assert.equal(s.prevWinPct, 25);
  assert.equal(quoteStats([], periodFor("month", "2026-12-04")).winPct, null);
});

test("recurring revenue: per-visit jobs become a monthly figure, fixed contracts stay a total", () => {
  assert.equal(Math.round(visitsPerMonth("weekly", null) * 100), 433);
  assert.equal(Math.round(visitsPerMonth("biweekly", null) * 100), 217);
  assert.equal(visitsPerMonth("monthly", null), 1);
  assert.equal(Math.round(visitsPerMonth("custom", 10) * 100), 304);
  assert.equal(visitsPerMonth("custom", 0), 0);
  assert.equal(visitsPerMonth(null, null), 0);

  const r = recurring([
    { billing: "per_visit", repeat: "weekly", intervalDays: null, subtotalCents: 6000, division: "lawn" },
    { billing: "per_visit", repeat: "biweekly", intervalDays: null, subtotalCents: 9000, division: "lawn" },
    { billing: "fixed", repeat: "weekly", intervalDays: null, subtotalCents: 85000, division: "snow" },
  ]);
  assert.equal(r.monthlyCents, 26000 + 19500);
  assert.equal(r.perVisitJobs, 2);
  assert.equal(r.contractCents, 85000);
  assert.equal(r.contractJobs, 1);
  assert.deepEqual(r.byDivision.map((d) => [d.division, d.jobs]), [["snow", 1], ["lawn", 2]]);
});

test("revenue per crew hour only counts visits with time logged", () => {
  const r = crewHours([
    { subtotalCents: 12000, minutes: 60, division: "lawn", crew: "Crew A" },
    { subtotalCents: 6000, minutes: 60, division: "lawn", crew: "Crew B" },
    { subtotalCents: 30000, minutes: 120, division: "exterior", crew: "Crew A" },
    { subtotalCents: 50000, minutes: 0, division: "exterior", crew: null }, // nobody clocked in: left out
  ]);
  assert.equal(r.visits, 4);
  assert.equal(r.timed, 3);
  assert.equal(r.revenueCents, 48000);
  assert.equal(r.minutes, 240);
  assert.equal(r.perHourCents, 12000);
  assert.deepEqual(r.byDivision.map((d) => [d.key, d.perHourCents]), [["exterior", 15000], ["lawn", 9000]]);
  assert.deepEqual(r.byCrew.map((d) => [d.key, d.perHourCents, d.visits]), [["Crew A", 14000, 2], ["Crew B", 6000, 1]]);
  assert.equal(crewHours([]).perHourCents, null);
});

test("lead sources: new clients, quotes, revenue, and what each marketing dollar brought back", () => {
  const p = periodFor("ytd", "2026-12-04");
  const clients: ClientRow[] = [
    { id: "a", name: "A", source: "Google", createdOn: "2026-02-01", status: "active" },
    { id: "b", name: "B", source: "Google", createdOn: "2025-06-01", status: "active" }, // older client, still earning
    { id: "c", name: "C", source: "Referral", createdOn: "2026-05-01", status: "active" },
    { id: "d", name: "D", source: "", createdOn: "2026-05-02", status: "lead" },
  ];
  const invoices = [inv("a", "2026-06-01", 100000), inv("b", "2026-07-01", 50000), inv("c", "2026-08-01", 80000), inv("x", "2026-08-01", 7000), inv("a", "2025-08-01", 999999)];
  const quotes: QuoteRow[] = [
    { client: "a", sentOn: "2026-02-02", outcome: "won", valueCents: 100000 },
    { client: "a", sentOn: "2026-03-02", outcome: "lost", valueCents: 40000 },
    { client: "c", sentOn: "2026-05-02", outcome: "won", valueCents: 80000 },
  ];
  const rows = leadSources(clients, invoices, quotes, { Google: 30000, "Door hanger": 12000 }, p);
  const by = Object.fromEntries(rows.map((r) => [r.source, r]));

  assert.deepEqual(rows.map((r) => r.source), ["Google", "Referral", NO_SOURCE, "Door hanger"]);
  assert.deepEqual([by.Google.newClients, by.Google.quotesSent, by.Google.quotesWon, by.Google.winPct, by.Google.revenueCents], [1, 2, 1, 50, 150000]);
  assert.equal(by.Google.costPerClientCents, 30000);
  assert.equal(by.Google.returnPerDollar, 5);
  // No spend entered is not "free": the return is left blank, not shown as infinite.
  assert.equal(by.Referral.returnPerDollar, null);
  assert.equal(by.Referral.costPerClientCents, null);
  // Money spent on a source that brought nobody still shows up, as a cost.
  assert.deepEqual([by["Door hanger"].spendCents, by["Door hanger"].newClients, by["Door hanger"].returnPerDollar, by["Door hanger"].costPerClientCents], [12000, 0, 0, null]);
  // A client with no source, and revenue from a client the CRM does not know, land in "Not recorded".
  assert.deepEqual([by[NO_SOURCE].newClients, by[NO_SOURCE].revenueCents], [1, 7000]);
});

test("marketing spend: bad months and amounts are dropped, months add up", () => {
  const spend = cleanSpend({
    "2026-05": { Google: 15000, " Facebook ": 5000, Bad: -1, Text: "9", Half: 10.5 },
    "2026-06": { Google: 20000 },
    "2026-13": { Google: 1 },
    nonsense: { Google: 1 },
    "2026-07": {},
  });
  assert.deepEqual(spend, { "2026-05": { Google: 15000, Facebook: 5000 }, "2026-06": { Google: 20000 } });
  assert.deepEqual(spendIn(spend, ["2026-05", "2026-06", "2026-07"]), { Google: 35000, Facebook: 5000 });
  assert.deepEqual(cleanSpend(null), {});
  assert.deepEqual(cleanSpend("x"), {});
});

test("cross-sell gaps: who has each service, and who has other work but not this", () => {
  const gaps = serviceGaps([["Lawn mowing", "Snow removal"], ["Lawn mowing"], ["Window cleaning"], []], ["Lawn mowing", "Snow removal", "Window cleaning", "Gutter cleaning"]);
  assert.deepEqual(gaps, [
    { service: "Lawn mowing", have: 2, without: 1 },
    { service: "Snow removal", have: 1, without: 2 },
    { service: "Window cleaning", have: 1, without: 2 },
    { service: "Gutter cleaning", have: 0, without: 3 },
  ]);
});
