# CRM Phase 6 test checklist: reports and cross-sell flags

About 15 minutes. Laptop first, then phone. **This phase only reads.** It
sends nothing to clients, changes no client record, and never writes to
Jobber or QuickBooks. The one thing it saves is the marketing spend you type
in.

## Before you start

- Merge order: Phase 1, 2, 3, 4, 5, then this one. Vercel shows the deploy as
  Ready. No tables or columns are added.
- Sign in as an owner. Reports are owner only.
- Run the Jobber import first (CRM Settings) so there is history to read.

## Laptop

1. **Menu.** Reports is in the menu (under Logs & Reporting once the menu
   regrouping is merged), and CRM Home has a Reports button.
2. **Where the numbers come from.** Open Reports. The blue note at the top
   says which numbers are read from the copy of Jobber's data and when the
   last import ran. While Invoices and Quotes are still on Jobber this is
   your real Jobber history, not test data.
3. **Check revenue against Jobber.** Pick "Last month". Compare the Revenue
   tile with Jobber's invoice report for the same month, before tax. They
   should match to the dollar. If the note says some invoices came across
   without a before-tax amount, those few include tax.
4. **Periods.** Tap each of the six periods. The heading shows the exact
   dates. Under Revenue, "Up" or "Down" compares with the same stretch
   before it.
5. **Chart.** Hover a column: the month and amount show. Press Tab until a
   column is selected: same thing. Press "Show table" for the plain numbers.
   The lighter column is this month so far.
6. **Receivables.** "Outstanding receivables" should add up to what Jobber
   says you are owed, split by how late it is. The Owed to you tile turns
   amber when anything is past due.
7. **Quote conversion.** Compare sent, won and win rate with Jobber's quote
   report for the same period.
8. **Lead sources.** Each source shows new clients, quotes won and revenue.
   Clients with no source are under "Not recorded": open one, set the lead
   source on Edit, come back, and they have moved.
9. **Marketing spend.** Open "Enter marketing spend". Pick a past month,
   type what you spent per source (try 300 for Google), save. The table now
   shows Spent, Back per $1 and Cost per new client for that source. Type
   letters in an amount: it refuses.
10. **Top clients.** Names link to the client. The subtitle says how much of
    your revenue the top five bring in.
11. **Booked work, recurring revenue, crew hours.** These count jobs entered
    in the CRM. They stay low until Jobs is run from here; that is expected.
    With a test job that has a finished visit and time logged, Revenue per
    crew hour shows a rate and says how many visits had time on them.
12. **Cross-sell on a client.** Open a client who has work on file. Overview
    shows "Offer next" with the services they do not have, and "Already
    has". Press "Quote one of these": a new draft quote opens for them.
    A lead with no work, or an archived client, shows no panel.
13. **Cross-sell gaps.** Back on Reports, the last panel lists each service
    with how many active clients do not have it. That is your call list.
14. **Owner only.** If you have an office sign-in, open
    `/admin/crm/reports` with it: "Owner sign-in needed".

## Phone

15. **Reports on the phone.** Open Reports. Tiles are two across, lead
    sources are cards, nothing scrolls sideways. Tap a chart column: its
    amount shows.
16. **Client page on the phone.** "Offer next" sits under the three tiles.
17. **Crew app unchanged.** Sign in at `/crew` with a PIN. No reports, no
    prices.

## What to watch after going live

- When you flip Invoices to the CRM, new revenue comes from CRM invoices and
  the Jobber copy stays in as history, so the chart does not start over.
  Money owed counts CRM invoices only from that day: collect or close out
  what is still open in Jobber there. Run one last Jobber import right
  before you flip, and flip at a month end so no month is split in two.
- Do not invoice the same work in both. It would be counted twice.
- Revenue per crew hour is only as good as the time crews log. If the page
  says under 80% of finished visits had time on them, fix the habit before
  trusting the rate.
- Lead source return is only as good as the lead source on each client.

## What was not checked from the build machine

Your real Jobber numbers. The reports were checked against made-up clients
(182 automated tests, plus a click-through on laptop and phone sizes). Step
3 is the real check: one month, to the dollar, against Jobber.
