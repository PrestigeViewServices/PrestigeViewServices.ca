import Link from "next/link";
import { ArrowDownRight, ArrowUpRight, Info } from "lucide-react";
import { getDb } from "@/lib/db";
import { NotConfigured } from "@/components/admin/not-configured";
import { PageHeader, Panel, adminBtn, td, th } from "@/components/admin/page-header";
import { ActionForm, SubmitButton } from "@/components/admin/crm/action-form";
import { OwnerOnly } from "@/components/admin/crm/owner-only";
import { RevenueChart, type MonthPoint } from "@/components/admin/crm/revenue-chart";
import { chip, chipOn, hint, input, label } from "@/components/admin/crm/styles";
import { saveSpendAction } from "@/app/admin/crm/report-actions";
import { getCrmActor, requireCrm } from "@/lib/crm/access";
import { LEAD_SOURCES } from "@/lib/crm/client-shared";
import { ALL_SERVICES } from "@/lib/crm/cross-sell";
import { ago } from "@/lib/crm/format";
import { labourRateCents } from "@/lib/crm/jobs";
import { CATEGORY_LABEL, torontoDay } from "@/lib/crm/quote-shared";
import {
  aging, bookedWork, collected, crewHours, isPeriodKey, leadSources, loadClientRows, loadClientServices, loadInvoiceRows, loadQuoteRows, loadRecurringJobs, loadTimedVisits,
  marketingSpend, NO_SOURCE, PERIOD_KEYS, PERIOD_LABEL, perClient, periodFor, quoteStats, recurring, revenue, revenueByMonth, serviceGaps, spendIn, type PeriodKey,
} from "@/lib/crm/reports";
import { hoursLabel, monthLabel } from "@/lib/crm/schedule-shared";
import { moduleSources } from "@/lib/crm/settings";

export const dynamic = "force-dynamic";
export const metadata = { title: "Reports" };

/** Whole dollars: reports are read at a glance, cents are noise here. */
const dollars = (cents: number) => `${cents < 0 ? "-" : ""}$${Math.round(Math.abs(cents) / 100).toLocaleString("en-CA")}`;
const perHour = (cents: number | null) => (cents == null ? "No time logged" : `${dollars(cents)}/hr`);
const division = (d: string) => (CATEGORY_LABEL as Record<string, string>)[d] ?? d;
const SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DEFAULT_PERIOD: PeriodKey = "last12";
/** "Jan 1, 2026" for a plain day. Read as the calendar day it is, with no timezone shift. */
const dayLabel = (d: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" }).format(new Date(`${d}T00:00:00Z`));

export default async function ReportsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireCrm();
  const db = getDb();
  if (!db) return <NotConfigured service="Database" reason="The CRM needs the database." envVars={["DATABASE_URL"]} />;
  const actor = await getCrmActor();
  if (actor?.kind !== "owner") return <OwnerOnly what="Reports" />;

  const sp = await searchParams;
  const key: PeriodKey = isPeriodKey(sp.p) ? sp.p : DEFAULT_PERIOD;
  const today = torontoDay();
  const period = periodFor(key, today);
  const chartMonths = periodFor("last12", today).months;
  const spendMonth = typeof sp.spend === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(sp.spend) ? sp.spend : today.slice(0, 7);
  const href = (p: PeriodKey, extra = "") => `/admin/crm/reports${p === DEFAULT_PERIOD && !extra ? "" : `?p=${p}${extra}`}`;

  const sources = await moduleSources(db);
  const [inv, quotes, clients, spend, booked, recurringJobs, timed, labourRate, moneyIn, services, lastImport] = await Promise.all([
    loadInvoiceRows(db, sources.invoices),
    loadQuoteRows(db, sources.quotes),
    loadClientRows(db),
    marketingSpend(db),
    bookedWork(db, today),
    loadRecurringJobs(db),
    loadTimedVisits(db, period),
    labourRateCents(db),
    sources.invoices === "crm" ? collected(db, period) : null,
    loadClientServices(db, today),
    db.jobberRecord.aggregate({ _max: { updatedAt: true } }).then((r) => r._max.updatedAt).catch(() => null),
  ]);

  const rev = revenue(inv.rows, period);
  const owed = aging(inv.rows, today);
  const clientsRev = perClient(inv.rows, period);
  const quote = quoteStats(quotes, period);
  const rec = recurring(recurringJobs);
  const hours = crewHours(timed);
  const bySource = leadSources(clients, inv.rows, quotes, spendIn(spend, period.months), period);
  const gaps = serviceGaps(services, ALL_SERVICES).filter((g) => g.have + g.without > 0);
  const nameOf = new Map(clients.map((c) => [c.id, c.name]));
  const chart: MonthPoint[] = revenueByMonth(inv.rows, chartMonths).map((m) => ({
    month: m.month,
    label: SHORT[Number(m.month.slice(5, 7)) - 1],
    long: monthLabel(`${m.month}-01`),
    cents: m.cents,
    partial: m.month === today.slice(0, 7),
  }));

  const onJobber = (["invoices", "quotes", "jobs"] as const).filter((m) => sources[m] === "jobber");
  const spendSources = [...new Set([...LEAD_SOURCES, ...clients.map((c) => c.source).filter(Boolean), ...Object.values(spend).flatMap((m) => Object.keys(m))])].slice(0, 30);
  const monthSpend = spend[spendMonth] ?? {};
  const totalSpend = bySource.reduce((a, r) => a + r.spendCents, 0);
  const withTime = hours.visits > 0 ? Math.round((hours.timed / hours.visits) * 100) : null;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Reports"
        description={`${period.label}: ${dayLabel(period.from)} to ${dayLabel(period.to)}. Money is shown before tax.`}
        actions={<Link href="/admin/crm" className={adminBtn.secondary}>CRM Home</Link>}
      />

      <nav className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1" aria-label="Period">
        {PERIOD_KEYS.map((p) => (
          <Link key={p} href={href(p)} className={p === key ? chipOn : chip} aria-current={p === key ? "page" : undefined}>{PERIOD_LABEL[p]}</Link>
        ))}
      </nav>

      {(onJobber.length > 0 || inv.history > 0) && (
        <div className="flex items-start gap-2 rounded-xl border border-sky-400/25 bg-sky-400/[0.07] p-3 text-[13px] text-sky-50">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-sky-300" aria-hidden />
          <p>
            {sources.invoices === "jobber" && "Revenue, receivables and revenue per client are read from the copy of Jobber's invoices. "}
            {sources.invoices === "crm" && inv.history > 0 && `Revenue counts CRM invoices, plus ${inv.history.toLocaleString("en-CA")} earlier invoice${inv.history === 1 ? "" : "s"} from the Jobber copy as history. Money owed counts CRM invoices only. `}
            {sources.quotes === "jobber" && "Quote conversion is read from the copy of Jobber's quotes. "}
            {sources.jobs === "jobber" && "Booked work, recurring revenue and crew hours only count jobs entered in the CRM, so they stay low until Jobs is switched over. "}
            {onJobber.length > 0 && (lastImport ? `Last import ${ago(lastImport)}.` : "Nothing has been imported from Jobber yet.")}
            {inv.taxIncluded > 0 && ` ${inv.taxIncluded} Jobber invoice${inv.taxIncluded === 1 ? "" : "s"} came across without a before-tax amount, so tax is included for ${inv.taxIncluded === 1 ? "that one" : "those"}.`}
          </p>
        </div>
      )}

      {/* ------------------------------------------------------------ Headline numbers */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
        <Tile label="Revenue" value={dollars(rev.invoicedCents)} sub={`${rev.count} invoice${rev.count === 1 ? "" : "s"}, ${dollars(rev.avgCents)} average`} delta={rev.changePct} />
        <Tile label="Owed to you" value={dollars(owed.totalCents)} sub={owed.overdueCents > 0 ? `${dollars(owed.overdueCents)} past due` : owed.count ? "Nothing past due" : "Nothing outstanding"} warn={owed.overdueCents > 0} />
        <Tile
          label="Quote win rate"
          value={quote.winPct == null ? "No quotes" : `${quote.winPct}%`}
          sub={quote.sent ? `${quote.won} won of ${quote.sent} sent` : "None sent in this period"}
          delta={quote.winPct != null && quote.prevWinPct != null ? quote.winPct - quote.prevWinPct : null}
          deltaUnit=" pts"
        />
        <Tile label="Recurring revenue" value={`${dollars(rec.monthlyCents)}/mo`} sub={rec.contractJobs ? `Plus ${dollars(rec.contractCents)} in fixed-price contracts` : `${rec.perVisitJobs} repeating job${rec.perVisitJobs === 1 ? "" : "s"}, while in season`} />
        <Tile label="Revenue per crew hour" value={perHour(hours.perHourCents)} sub={hours.visits ? `${hours.timed} of ${hours.visits} finished visits had time logged` : "No finished visits in this period"} />
        <Tile label="Revenue per client" value={dollars(clientsRev.avgCents)} sub={`${clientsRev.clients} client${clientsRev.clients === 1 ? "" : "s"} invoiced`} />
      </div>

      <div className="grid gap-5 lg:grid-cols-3">
        <div className="space-y-5 lg:col-span-2">
          {/* ------------------------------------------------------------ Revenue by month */}
          <Panel title="Revenue by month" subtitle="The last 12 months, by invoice date">
            <RevenueChart data={chart} />
            {moneyIn && (
              <p className="mt-3 border-t border-white/[0.06] pt-3 text-[13px] text-slate-300">
                Money received in this period: <span className="font-semibold tabular-nums text-white">{dollars(moneyIn.cents)}</span>
                <span className="text-slate-500"> from {moneyIn.count} payment{moneyIn.count === 1 ? "" : "s"}, tax included{moneyIn.refundsCents > 0 ? `, after ${dollars(moneyIn.refundsCents)} refunded` : ""}.</span>
              </p>
            )}
          </Panel>

          {/* ------------------------------------------------------------ Lead sources */}
          <Panel title="Lead sources" subtitle={`${period.label}. Revenue counts every client from that source, new or not.`}>
            {bySource.length === 0 ? (
              <p className="text-[13px] text-slate-500">No clients, quotes or invoices in this period.</p>
            ) : (
              <>
                <ul className="space-y-2 md:hidden">
                  {bySource.map((r) => (
                    <li key={r.source} className="rounded-lg border border-white/[0.07] bg-white/[0.02] p-3">
                      <div className="flex items-start justify-between gap-2">
                        <p className={`text-[14px] font-semibold ${r.source === NO_SOURCE ? "text-slate-400" : "text-white"}`}>{r.source}</p>
                        <p className="text-[14px] font-semibold tabular-nums text-white">{dollars(r.revenueCents)}</p>
                      </div>
                      <p className="mt-1 text-[12.5px] text-slate-400">
                        {r.newClients} new client{r.newClients === 1 ? "" : "s"} · {r.quotesSent ? `${r.quotesWon} of ${r.quotesSent} quotes won` : "no quotes sent"}
                      </p>
                      <p className="mt-0.5 text-[12.5px] text-slate-400">
                        {r.spendCents > 0 ? `Spent ${dollars(r.spendCents)} · ${r.returnPerDollar}x back${r.costPerClientCents != null ? ` · ${dollars(r.costPerClientCents)} per new client` : ""}` : "No spend entered"}
                      </p>
                    </li>
                  ))}
                </ul>
                <div className="hidden overflow-x-auto md:block">
                  <table className="w-full">
                    <thead>
                      <tr>
                        <th className={th}>Source</th>
                        <th className={`${th} whitespace-nowrap text-right`}>New clients</th>
                        <th className={`${th} whitespace-nowrap text-right`}>Quotes won</th>
                        <th className={`${th} text-right`}>Revenue</th>
                        <th className={`${th} text-right`}>Spent</th>
                        <th className={`${th} whitespace-nowrap text-right`}>Back per $1</th>
                        <th className={`${th} whitespace-nowrap text-right`}>Cost per new client</th>
                      </tr>
                    </thead>
                    <tbody>
                      {bySource.map((r) => (
                        <tr key={r.source} className="border-t border-white/[0.05]">
                          <td className={`${td} whitespace-nowrap ${r.source === NO_SOURCE ? "text-slate-400" : "font-medium text-white"}`}>{r.source}</td>
                          <td className={`${td} text-right tabular-nums text-slate-200`}>{r.newClients}</td>
                          <td className={`${td} whitespace-nowrap text-right tabular-nums text-slate-200`}>{r.quotesSent ? `${r.quotesWon} of ${r.quotesSent} (${r.winPct}%)` : "None sent"}</td>
                          <td className={`${td} text-right tabular-nums font-medium text-white`}>{dollars(r.revenueCents)}</td>
                          <td className={`${td} whitespace-nowrap text-right tabular-nums text-slate-200`}>{r.spendCents > 0 ? dollars(r.spendCents) : <span className="text-slate-500">None entered</span>}</td>
                          <td className={`${td} text-right tabular-nums text-slate-200`}>{r.returnPerDollar != null ? `$${r.returnPerDollar.toFixed(2)}` : ""}</td>
                          <td className={`${td} text-right tabular-nums text-slate-200`}>{r.costPerClientCents != null ? dollars(r.costPerClientCents) : ""}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
            <p className={hint}>
              {totalSpend > 0 ? `${dollars(totalSpend)} of marketing spend is counted here, for the whole months in this period.` : "Enter what you spend on marketing below to see what each dollar brings back."}
              {bySource.some((r) => r.source === NO_SOURCE) && " Fill in the lead source on a client's page to move them out of Not recorded."}
            </p>

            <details className="mt-4 rounded-lg border border-white/[0.07] bg-white/[0.02]" open={typeof sp.spend === "string"}>
              <summary className="cursor-pointer px-3 py-2.5 text-[13px] font-medium text-slate-200">Enter marketing spend</summary>
              <div className="space-y-3 border-t border-white/[0.07] p-3">
                <form method="get" action="/admin/crm/reports" className="flex items-end gap-2">
                  <input type="hidden" name="p" value={key} />
                  <div>
                    <label htmlFor="spend-month" className={label}>Month</label>
                    <input id="spend-month" type="month" name="spend" defaultValue={spendMonth} max={today.slice(0, 7)} className={`${input} w-44`} />
                  </div>
                  <button type="submit" className={adminBtn.secondary}>Show month</button>
                </form>
                <ActionForm action={saveSpendAction} className="space-y-3">
                  <input type="hidden" name="month" value={spendMonth} />
                  <p className="text-[13px] text-slate-300">Spent in <span className="font-semibold text-white">{monthLabel(`${spendMonth}-01`)}</span>, in dollars. Leave blank where you spent nothing.</p>
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                    {spendSources.map((source, i) => (
                      <div key={source}>
                        <label htmlFor={`spend-${i}`} className={label}>{source}</label>
                        <input type="hidden" name={`source_${i}`} value={source} />
                        <input id={`spend-${i}`} name={`amount_${i}`} inputMode="decimal" placeholder="0" defaultValue={monthSpend[source] ? (monthSpend[source] / 100).toFixed(2) : ""} className={input} />
                      </div>
                    ))}
                  </div>
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                    <div>
                      <label htmlFor="spend-other-name" className={label}>Another source</label>
                      <input id="spend-other-name" name={`source_${spendSources.length}`} maxLength={80} placeholder="Radio ad" className={input} />
                    </div>
                    <div>
                      <label htmlFor="spend-other-amount" className={label}>Amount</label>
                      <input id="spend-other-amount" name={`amount_${spendSources.length}`} inputMode="decimal" placeholder="0" className={input} />
                    </div>
                  </div>
                  <SubmitButton className={adminBtn.primary}>Save {monthLabel(`${spendMonth}-01`)}</SubmitButton>
                </ActionForm>
              </div>
            </details>
          </Panel>

          {/* ------------------------------------------------------------ Revenue per client */}
          <Panel title="Top clients" subtitle={clientsRev.topSharePct != null ? `${period.label}. The top five bring in ${clientsRev.topSharePct}% of revenue.` : period.label}>
            {clientsRev.top.length === 0 ? (
              <p className="text-[13px] text-slate-500">Nothing invoiced in this period.</p>
            ) : (
              <ol className="space-y-2">
                {clientsRev.top.map((c, i) => {
                  const known = nameOf.get(c.client);
                  return (
                    <li key={c.client} className="grid grid-cols-[1.25rem_minmax(0,1fr)_auto] items-center gap-x-2 gap-y-1">
                      <span className="text-[12px] tabular-nums text-slate-500">{i + 1}</span>
                      {known ? (
                        <Link href={`/admin/crm/clients/${c.client}`} className="truncate text-[13.5px] font-medium text-white hover:text-primary">{known}</Link>
                      ) : (
                        <span className="truncate text-[13.5px] text-slate-400">A Jobber client not imported yet</span>
                      )}
                      <span className="text-[13.5px] font-semibold tabular-nums text-white">{dollars(c.cents)}</span>
                      <span aria-hidden />
                      <span className="h-1.5 overflow-hidden rounded-full bg-white/[0.06]"><span className="block h-full rounded-full bg-[#3B82F6]" style={{ width: `${Math.max(2, Math.round((c.cents / clientsRev.top[0].cents) * 100))}%` }} /></span>
                      <span className="text-right text-[11.5px] tabular-nums text-slate-500">{c.sharePct}% · {c.invoices} inv.</span>
                    </li>
                  );
                })}
              </ol>
            )}
          </Panel>
        </div>

        <div className="space-y-5">
          {/* ------------------------------------------------------------ Booked work */}
          <Panel title="Booked work" subtitle="What is on the books from today">
            <dl className="space-y-2.5">
              <Line k="Next 7 days" v={dollars(booked.next7Cents)} sub={`${booked.next7} visit${booked.next7 === 1 ? "" : "s"}`} />
              <Line k="Next 30 days" v={dollars(booked.next30Cents)} sub={`${booked.next30} visit${booked.next30 === 1 ? "" : "s"}`} />
              <Line k="Next 90 days" v={dollars(booked.next90Cents)} sub={`${booked.next90} visit${booked.next90 === 1 ? "" : "s"}`} />
              <Line k="Waiting for a day" v={dollars(booked.unscheduledCents)} sub={`${booked.unscheduled} visit${booked.unscheduled === 1 ? "" : "s"} unscheduled or skipped`} href="/admin/crm/schedule" />
              <Line k="Approved quotes, no job yet" v={dollars(booked.approvedQuotesCents)} sub={`${booked.approvedQuotes} quote${booked.approvedQuotes === 1 ? "" : "s"}`} href="/admin/crm/quotes?status=approved" />
              <Line k="Finished, not invoiced" v={dollars(booked.notInvoicedCents)} sub={`${booked.notInvoiced} visit${booked.notInvoiced === 1 ? "" : "s"}`} href="/admin/crm/invoices/batch" warn={booked.notInvoicedCents > 0} />
            </dl>
          </Panel>

          {/* ------------------------------------------------------------ Receivables */}
          <Panel title="Outstanding receivables" subtitle={owed.count ? `${owed.count} unpaid invoice${owed.count === 1 ? "" : "s"}, tax included` : "Nothing unpaid"} action={<Link href="/admin/crm/invoices" className="text-[12px] font-medium text-slate-400 hover:text-white">Invoices</Link>}>
            <ul className="space-y-3">
              {owed.buckets.map((b) => (
                <li key={b.label}>
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-[13px] text-slate-300">{b.label}</span>
                    <span className="text-[13.5px] font-semibold tabular-nums text-white">{dollars(b.cents)} <span className="text-[11.5px] font-normal text-slate-500">· {b.count}</span></span>
                  </div>
                  <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-white/[0.06]" aria-hidden>
                    <div className="h-full rounded-full bg-[#3B82F6]" style={{ width: `${owed.totalCents > 0 ? Math.round((b.cents / owed.totalCents) * 100) : 0}%` }} />
                  </div>
                </li>
              ))}
            </ul>
          </Panel>

          {/* ------------------------------------------------------------ Quotes */}
          <Panel title="Quote conversion" subtitle={`Quotes sent in ${period.label.toLowerCase()}`}>
            <dl className="space-y-2.5">
              <Line k="Sent" v={String(quote.sent)} sub={dollars(quote.sentCents)} />
              <Line k="Won" v={String(quote.won)} sub={dollars(quote.wonCents)} />
              <Line k="Lost" v={String(quote.lost)} />
              <Line k="Still open" v={String(quote.open)} sub={quote.open ? "Follow these up" : undefined} href={quote.open ? "/admin/crm/quotes" : undefined} />
              <Line k="Win rate" v={quote.winPct == null ? "No quotes" : `${quote.winPct}%`} sub={quote.prevWinPct != null ? `${quote.prevWinPct}% the period before` : undefined} />
            </dl>
          </Panel>

          {/* ------------------------------------------------------------ Recurring */}
          <Panel title="Recurring revenue" subtitle="Active repeating jobs">
            {rec.byDivision.length === 0 ? (
              <p className="text-[13px] text-slate-500">No active repeating jobs in the CRM yet.</p>
            ) : (
              <dl className="space-y-2.5">
                {rec.byDivision.map((d) => (
                  <Line key={d.division} k={division(d.division)} v={d.monthlyCents > 0 ? `${dollars(d.monthlyCents)}/mo` : dollars(d.contractCents)} sub={`${d.jobs} job${d.jobs === 1 ? "" : "s"}${d.monthlyCents > 0 && d.contractCents > 0 ? `, plus ${dollars(d.contractCents)} fixed` : d.contractCents > 0 ? ", fixed-price contracts" : ""}`} />
                ))}
              </dl>
            )}
            <p className={hint}>Monthly figures are an average month while the job is in season. Fixed-price contracts (a snow season) are shown as their full price.</p>
          </Panel>

          {/* ------------------------------------------------------------ Crew hours */}
          <Panel title="Revenue per crew hour" subtitle={`${period.label}. Each-visit jobs only.`}>
            {hours.timed === 0 ? (
              <p className="text-[13px] text-slate-500">No finished visits with time logged in this period. Crews log time by tapping Start and Finish in the crew app.</p>
            ) : (
              <>
                <dl className="space-y-2.5">
                  <Line k="All crews" v={perHour(hours.perHourCents)} sub={`${hoursLabel(hours.minutes)} of crew time, ${dollars(hours.revenueCents)}`} />
                  {hours.byDivision.map((d) => <Line key={`d-${d.key}`} k={division(d.key)} v={perHour(d.perHourCents)} sub={`${hoursLabel(d.minutes)}, ${d.visits} visit${d.visits === 1 ? "" : "s"}`} />)}
                </dl>
                {hours.byCrew.length > 1 && (
                  <dl className="mt-3 space-y-2.5 border-t border-white/[0.06] pt-3">
                    {hours.byCrew.map((d) => <Line key={`c-${d.key}`} k={d.key} v={perHour(d.perHourCents)} sub={`${hoursLabel(d.minutes)}, ${d.visits} visit${d.visits === 1 ? "" : "s"}`} />)}
                  </dl>
                )}
              </>
            )}
            <p className={hint}>
              {labourRate > 0 ? `Labour costs you ${dollars(labourRate)} per crew hour (set in CRM Settings). ` : "Set your labour cost per hour in CRM Settings to compare. "}
              {withTime != null && withTime < 80 && `Only ${withTime}% of finished visits had time logged, so treat this as a sample.`}
            </p>
          </Panel>

          {/* ------------------------------------------------------------ Cross-sell */}
          <Panel title="Cross-sell gaps" subtitle="Active clients with work on file">
            {gaps.length === 0 ? (
              <p className="text-[13px] text-slate-500">No active clients with work on file yet.</p>
            ) : (
              <ul className="space-y-3">
                {gaps.map((g) => (
                  <li key={g.service}>
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="min-w-0 text-[13px] text-slate-300">{g.service}</span>
                      <span className="shrink-0 whitespace-nowrap text-[12.5px] tabular-nums text-slate-400"><span className="font-semibold text-white">{g.without}</span> without · {g.have} have it</span>
                    </div>
                    <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-white/[0.06]" aria-hidden>
                      <div className="h-full rounded-full bg-[#3B82F6]" style={{ width: `${Math.round((g.have / (g.have + g.without)) * 100)}%` }} />
                    </div>
                  </li>
                ))}
              </ul>
            )}
            <p className={hint}>The bar is the share of clients who already have the service. Each client's page lists what to offer them next.</p>
          </Panel>
        </div>
      </div>
    </div>
  );
}

function Tile({ label: name, value, sub, delta, deltaUnit = "%", warn }: { label: string; value: string; sub: string; delta?: number | null; deltaUnit?: string; warn?: boolean }) {
  return (
    <div className={`rounded-xl border p-3 ${warn ? "border-amber-400/25 bg-amber-400/[0.06]" : "border-white/[0.07] bg-[#0E1322]"}`}>
      <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">{name}</p>
      <p className="mt-1 text-[20px] font-semibold tabular-nums text-white">{value}</p>
      {delta != null && delta !== 0 && (
        <p className={`mt-0.5 inline-flex items-center gap-0.5 text-[12px] font-medium tabular-nums ${delta > 0 ? "text-emerald-300" : "text-rose-300"}`}>
          {delta > 0 ? <ArrowUpRight className="h-3.5 w-3.5" aria-hidden /> : <ArrowDownRight className="h-3.5 w-3.5" aria-hidden />}
          {delta > 0 ? "Up" : "Down"} {Math.abs(delta)}{deltaUnit} <span className="font-normal text-slate-500">on the period before</span>
        </p>
      )}
      <p className="mt-0.5 text-[11.5px] text-slate-500">{sub}</p>
    </div>
  );
}

function Line({ k, v, sub, href, warn }: { k: string; v: string; sub?: string; href?: string; warn?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="min-w-0 text-[13px] text-slate-300">
        {href ? <Link href={href} className="underline decoration-white/20 underline-offset-2 hover:text-white">{k}</Link> : k}
        {sub && <span className="block text-[11.5px] text-slate-500">{sub}</span>}
      </dt>
      <dd className={`shrink-0 text-[14px] font-semibold tabular-nums ${warn ? "text-amber-200" : "text-white"}`}>{v}</dd>
    </div>
  );
}
