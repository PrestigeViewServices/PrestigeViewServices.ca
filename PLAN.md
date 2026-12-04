# PVS CRM and field service module — plan

Goal: a CRM and field service module at `/admin/crm` that can replace Jobber
for Prestige View Services. Jobber stays the source of truth for each module
until the owner flips that module's switch.

## What the repo actually has (differs from the brief)

| Brief said | What is in the code | What the plan does |
| --- | --- | --- |
| Clerk auth | No Clerk. In-house login: owner password and saved dashboard sign-ins (`lib/admin-session.ts`), every sign-in has full access and the session does not say who is signed in | Session now carries the sign-in's email. Each sign-in gets a role: owner or office. Old sessions keep working as owner |
| Existing Jobber GraphQL sync | `lib/jobber.ts` only pulls invoices to award loyalty points. No client, property, quote, job or visit sync exists | New importer in `lib/crm/jobber-import.ts`, reusing the existing OAuth token handling. The loyalty sync is not touched |
| Crew app with PIN login | As described: `/crew`, `GamePlan`, `GamePlanStop`, points | Reused as is. Visits are pushed into game plan stops |
| Prisma + Postgres | As described. Migrations run on every Vercel build (`scripts/vercel-build.mjs`) | Every migration is additive. Nothing is dropped or renamed |
| Email provider | Resend over plain HTTP. Twilio over plain HTTP (owner alerts only) | Same approach for client email and SMS. No new npm packages |
| Tests | None, no test runner | Node's built-in test runner through `tsx`, no new dependency |

There is also an older half-built ops model (`Customer`, `Property`, `Account`,
`Job`, `Invoice`, `Service`, `RecurringContract`) behind Accounts, Job Pipeline
and Crew Dispatch. Its invoices are status only, one invoice per job, no line
items.

## Decisions made (say so if you want any reversed)

1. **`Customer` and `Property` are extended, not duplicated.** They are the CRM
   client and property tables, with new columns added. Existing pages keep
   working. Everything else new is a new table prefixed `Crm` so nothing
   collides with the old `Job`, `Invoice`, `Service` or `QuoteStatus`.
2. **Statuses are text columns validated in code**, not Postgres enums, so later
   status changes never need a risky enum migration.
3. **Jobber data lands in a staging table first** (`JobberRecord`, raw JSON,
   keyed by Jobber id). Clients and properties are written into the real tables
   in Phase 1. Quotes, jobs, visits, invoices and products are staged in Phase 1
   and shown read-only on the client page as "From Jobber", then written into
   their own tables as each phase lands. Re-running the import never duplicates.
4. **Per-module switches** (`clients`, `requests`, `quotes`, `jobs`,
   `invoices`): each is `jobber` (default) or `crm`. While a module is on
   `jobber`, fields that come from Jobber are read-only here and refreshed by
   the import; CRM-only fields (tags, notes, files, access notes, consent) are
   always editable. Once flipped to `crm`, the import stops touching that module.
5. **No message reaches a customer by default.** Messaging ships in test mode:
   texts and emails are written to an outbox and only delivered to the owner's
   own number and inbox. Going live is an owner-only switch, and each automation
   (follow-ups, reminders, review requests) has its own switch, all off.
6. **Money is integer cents. HST 13% is calculated per taxable line total and
   rounded once per document.** Timezone is America/Toronto everywhere; calendar
   days are stored as `YYYY-MM-DD` text like the game plan already does.
7. **"Live updates" means the page refreshes itself every 20 to 30 seconds**,
   the same way the crew app does. No websocket service is added.
8. **Roles.** Owner: everything. Office: clients, requests, quotes, jobs,
   schedule, inbox, invoices and recording payments; no settings, switches,
   imports, sign-ins, QuickBooks or reports. Crew lead and crew: `/crew` only
   with their PIN, their own crew's day; leads see client phone numbers.
   Existing sign-ins stay owners. A sign-in added from now on starts as
   Office. **Limit as shipped in Phase 1:** the role only gates the CRM and the
   Sign-ins page. An office sign-in can still open the older dashboard pages
   (leads, pricing, site content), so give office sign-ins only to people you
   trust with those.
9. **Geocoding uses the address table already in the database** (the StatCan
   addresses loaded for canvassing) so client addresses are not sent to an
   outside service. Jobber's own coordinates are used when present. There is no
   outside geocoder: an address the table does not know gets a pin by hand or
   from "Use my location" on a phone at the property. A hand-set pin is never
   overwritten by an import.
10. **Drive time is an estimate** from straight-line distance and a road factor,
    not live traffic. It is good enough to compare route density between days.
11. **The old Accounts, Job Pipeline and Crew Dispatch pages stay** until
    Phase 3 is in use, then they are hidden from the menu (not deleted).
12. **Jobber's "texting allowed" flag is imported as text consent**, recorded as
    "Imported from Jobber (texting was allowed there)", only when the client's
    consent is still "not asked". It never overrides a "no". If you would
    rather re-ask everyone, say so and the import will leave consent alone.
13. **The Jobber import re-reads everything on each run** (once a day by cron
    after you start the first one by hand). It is safe to repeat, but it is
    not incremental yet.

## Data model

Existing tables extended (new nullable columns only):

- `Customer`: kind (residential or commercial), companyName, status, tags,
  leadSource, contactPref, smsConsent + when + how, emailMarketingOk, billing
  address, jobberClientId, archivedAt, stripeCustomerId (P5), qboCustomerId (P5)
- `Property`: street2, country, gateCode, petNotes, accessNotes,
  geocodeSource, jobberPropertyId, archivedAt (photos are attachments linked
  to the property)
- `AdminCredential`: role, name
- `ActivityLog`: actorName, actorKind, summary
- `GamePlanStop` (P3): crmVisitId, onMyWayAt, startedAt, checklist

New tables by phase:

| Phase | Tables |
| --- | --- |
| 1 | `CrmContact`, `CrmContactMethod`, `CrmNote`, `CrmAttachment`, `CrmSavedView`, `CrmSetting`, `JobberRecord`, `CrmSyncRun` |
| 2 | `CrmRequest`, `CrmCatalogItem`, `CrmQuote`, `CrmQuoteLine`, `CrmOutbox`, `CrmJob`, `CrmJobLine` (a converted quote needs somewhere to land) |
| 3 | `CrmVisit`, `CrmVisitLine`, `CrmTimeEntry`, plus scheduling columns on `CrmJob` |
| 4 | `CrmThread`, `CrmMessage`, `CrmTemplate`, `CrmReminderRule`, `CrmSavedReply`, plus `clientReply`, `clientReplyAt`, `linkVersion` on `CrmVisit` |
| 5 | `CrmInvoice`, `CrmInvoiceLine`, `CrmPayment`, `CrmCreditEntry`, `CrmInstallment`, plus `invoiceId` on `CrmVisit` and `hubLinkVersion` on `Customer` (no hub token table: the hub link is signed like the others) |
| 6 | none (reports read existing tables) |

Every create, edit, status change, import and send writes an `ActivityLog` row
with who, what and a plain-English summary. Each record page shows its log.

## Routes

Staff (`/admin/crm`, inside the existing admin shell):

- `/admin/crm` overview and module switches status
- `/admin/crm/clients`, `/new`, `/[id]`, `/[id]/edit`, `/import`
- `/admin/crm/settings` (owner): switches, Jobber import, messaging mode
- P2: `/admin/crm/requests`, `/admin/crm/catalog`, `/admin/crm/quotes`, `/[id]`,
  `/admin/crm/jobs/[id]` (read only until P3), `/admin/crm/outbox`
- P3: `/admin/crm/jobs`, `/new`, `/[id]`, `/admin/crm/visits/[id]`,
  `/admin/crm/schedule` (week, day, month, list, map), `/admin/crm/routes`
- P4: `/admin/crm/inbox`, `/[id]`, `/admin/crm/messages` (automations, reminder
  times, wording, saved replies, text number setup)
- P5: `/admin/crm/invoices`, `/batch`, `/[id]`, `/admin/crm/payments`,
  `/admin/crm/billing` (owner: terms, Stripe, QuickBooks)
- P6: `/admin/crm/reports` (owner), plus the "Offer next" panel on the
  client page

Public, by secure link. The link is `/q/<quote id>-<signature>`: the signature
is an HMAC of the quote id and a per-quote version number, keyed by
`CRM_LINK_SECRET`. Nothing secret is stored in the database, "Cancel links"
bumps the version, and a wrong or old link gets one generic notice. These
pages load no analytics, send no referrer and are closed to search engines.

- P2: `/q/[slug]` quote page (view, pick options, sign to approve, ask for changes)
- P2: the website's quote forms (`/request-service`, `/quote`, `/contact`,
  `/fall-winter`, `/winter-packages`) keep today's form until the owner
  switches Requests to the CRM. From then on all five show the CRM's own form,
  which writes a `CrmRequest`. They switch together so leads never split
  between two systems.
- P4: `/v/[slug]` visit summary (what was done and the crew's photos; no prices)
- P5: `/pay/[slug]` invoice page, `/hub/[slug]` client hub

Machine endpoints: `/api/cron/crm` (one idempotent runner for follow-ups,
reminders, visit generation, overdue checks), `/api/crm/twilio` (inbound SMS,
signature checked), `/api/crm/stripe` (webhook, signature checked),
`/api/crm/qbo/*` (OAuth), `/api/crm/pay` (starts a card checkout from the pay
page), `/api/crm/hub` (a request for more work from the client hub).

## Phases (one pull request each, stacked)

1. **Clients and properties**: foundation (roles, activity log, switches),
   client and property records, contacts, tags, notes, files, search, filters,
   saved views, CSV import and export, Jobber import.
2. **Requests and quotes**: request pipeline, public form hook, catalog,
   quotes with optional add-ons and good/better/best, client quote page with
   signature, follow-ups, one-click convert to job.
3. **Jobs and schedule**: one-off and recurring jobs, visit generation,
   schedule views, drag to reschedule, route order and density, push to the
   crew game plan, on my way / start / complete, time tracking, points.
4. **Reminders and inbox**: templates, 48 h and 24 h reminders, C / R replies,
   STOP / START, quiet hours 8am to 8pm, on-my-way, complete, review request,
   invoice reminders, two-way inbox.
5. **Invoices and payments**: invoices from jobs and visits, batch and
   installment billing, deposits, credits, Stripe links and cards on file,
   manual payments, receipts, client hub, QuickBooks Online sync.
6. **Reporting**: revenue, booked work, receivables, quote conversion,
   recurring revenue, revenue per crew hour and per client, lead source ROI,
   cross-sell flags.

Each PR carries its migration, fake seed data (`npm run db:seed:crm`), tests
for the core logic (`npm test`), and a phone and laptop checklist in
`docs/crm/`.

## Phase 3 as built (jobs, schedule, routes, crew app)

- **Jobs** are one-off or repeating (weekly, every two weeks, monthly, or every
  so many days, with an optional season end). A repeating job keeps 70 days
  of visits booked ahead; the daily cron tops it up. A one-off job gets one
  visit and closes itself when that visit is done.
- **A visit you change by hand stays changed.** Moving a visit, or editing its
  lines, pins it: later edits to the job's pattern never move or rewrite it.
- **Schedule**: week (default), day (one column per crew), month, list and map.
  Drag and drop on a laptop; tap a visit for a move sheet on a phone. Filters
  by crew and division; colour by division. Skipped visits come back to the
  Unscheduled panel with the crew's reason so they get rebooked.
- **Nothing reaches a crew until you press "Send to crew app"** for that day.
  After that, changes to that day update the crew's game plan on their next
  refresh. Hand-typed game plan stops are never touched. Crews see address,
  time window, service, checklist, gate and pet notes. Never prices.
- **Crew app additions**: On my way, Start job (starts the clock), a per-visit
  checklist, and the existing Done with photos / Skip with reason, which now
  also close the CRM visit and stop the clock.
- **Points**: stop-done points work as before. One optional rule, "checklist
  fully ticked", is added switched OFF.
- **Job costing**: crew time is person-minutes (clock time x crew size) from
  the crew app or typed in by the office. The labour rate is one number in CRM
  Settings (owner only). Shows revenue per crew hour and margin after labour.
- **Routes**: per crew per day: stop order, estimated distance and drive time,
  km per stop, share of the day spent driving, booked dollars per crew hour.
  "Best order" reorders the stops still to do (nearest-neighbour plus a 2-opt
  pass) from the yard set in CRM Settings.
- **Distances are estimates** (straight line x 1.35 at 40 km/h), good for
  comparing days, not for promising arrival times.
- **Map tiles come from OpenStreetMap.** The browser fetches map squares from
  their servers; no client names or addresses are sent, only which squares of
  the map are on screen. Pins are drawn by this site.
- **Switch**: "Jobs" is a new module switch. While it says Jobber, the Jobs
  list shows a notice that Jobber is still the record of truth; the CRM's
  jobs and schedule work either way so you can trial them side by side.
- **Not done in this phase**: hiding the old Accounts, Job Pipeline and Crew
  Dispatch pages (decision 11). Done in the menu regrouping after Phase 6,
  see "Admin menu as built".

## Phase 4 as built (reminders and inbox)

- **Nothing is on by default.** Each automatic message (visit reminders,
  on-my-way text, job complete, review request, invoice reminders) is its own
  switch, off until an owner types ON. Messaging test mode still applies on
  top: in test mode a switched-on automation writes the message and delivers
  a TEST copy to the owner only.
- **Reminders**: 48 h and 24 h before the arrival window by default, by text
  and email. Times and channels can be set per service type (lawn, exterior,
  snow, interlock, lights). A client who prefers one way of being reached
  gets only that one. A visit that moves gets reminders for its new day and
  anything queued for the old day is cancelled.
- **Timing**: the site's runner fires once each morning, so 48 h means two
  mornings before and 24 h means the morning before. An "every hour" setting
  exists for when an hourly runner is added (open question 12).
- **C and R**: a client replying C confirms the next visit they were
  reminded of; R flags it. Both show on the schedule card and visit page. R
  also flags the conversation, raises a bell notification and sends a short
  acknowledgement. Only a message that is just the keyword counts, so "can
  you come Friday" is treated as a normal message.
- **STOP / START**: handled before anything else, never rate-limited, and
  written to the client record with the date and how. A client who opted out
  cannot be texted from the inbox either.
- **Wording**: every message has a text and (where it makes sense) an email
  version, editable per service type, with merge fields (name, service, date,
  time window, address, crew, phone, photo link, review link). Unknown fields
  are refused and a live preview shows made-up details. Reminder texts must
  keep the C / R instruction.
- **Inbox**: one conversation per client with texts, emails sent from here,
  internal notes and the automatic messages in one timeline; unread state,
  assign to a staff member, close and reopen, saved replies. A text from an
  unknown number opens a conversation that can be linked to a client.
- **Inbound texts** arrive at `/api/crm/twilio`. Every request must carry a
  valid Twilio signature; a repeat delivery of the same message changes
  nothing; replies always go through the outbox.
- **Job complete** links to a private page (`/v/...`) with what was ticked
  off and the crew's photos. No prices, no staff notes, no analytics.
- **Review requests** need a review link, wait a set number of hours, go by
  one channel, skip clients who opted out of marketing email, and are capped
  at one per client every 90 days.
- **Email replies from clients are not pulled in yet** (open question 11).
  Emails sent from the inbox work; the client's answer lands in the normal
  business mailbox, and staff can log it on the conversation by hand.
- **Fixed along the way**: the daily runner reported a failure even when
  every step had worked (it misread the outbox's count of failed messages).
  It did its work regardless; it now reports correctly.
- **Switch**: "Inbox replies to clients" is a new module switch. Replies
  written in the inbox reach real clients only when messaging is live and
  that switch is on the CRM.

## Phase 5 as built (invoices, payments, client hub, QuickBooks)

- **Nothing is on by default.** Sending an invoice is always a button you
  press, and it is a test to the owner until messaging is live and Invoices
  is switched to the CRM. Overdue reminders and receipts are their own
  switches (off). QuickBooks is off until connected, mapped and switched on.
  Card payment is off until the Stripe keys are in Vercel.
- **Invoices** come from one visit, a client's finished visits, a whole job,
  a blank sheet, or in a batch (one draft per client). A visit can be on one
  invoice only. Numbers count up and are always above Jobber's highest
  number in the import, so the two never share a number. HST is 13% on
  taxable lines, worked out the same way as quotes.
- **A sent invoice is locked**, so it always matches what the client
  received. To change it: void it (number kept, visits freed) and issue a
  new one. An invoice with payments cannot be voided until they are refunded.
- **Payments**: e-transfer, cash, cheque, card, other. Less than the balance
  leaves it partly paid. More than the balance becomes client credit. Money
  with no invoice is held as credit. Credit is used on an invoice with one
  press. Refunds are recorded by an owner (credit is taken back first, then
  the invoice reopens). Two payments at the same moment cannot both count
  twice, and a repeated card notice from Stripe changes nothing.
- **Deposits** are their own invoice with no HST. Paying one puts the same
  amount on the client's credit, to use on the final invoice. Whether HST
  should be charged on the deposit itself is an accountant question (open
  question 13).
- **Payment schedules** (snow contracts, big installs): a fixed-price job
  can be split into up to 24 dated payments. Each becomes a draft invoice 7
  days before its date (the days are a setting) and the bell says so.
  Drafts are never sent automatically. Voiding one puts that payment back
  on the schedule, so it is drafted again next morning unless the schedule
  is changed.
- **Overdue reminders**: 3, 10 and 21 days after the due date by default,
  one message per step, by the client's preferred way.
- **Stripe**: the client pays the full balance from the pay page, with the
  option to save the card. A saved card can be charged from the invoice
  page. Card details never touch this site. Refund card payments in Stripe:
  they record themselves here. A card payment for an invoice that was voided
  in the meantime is kept as client credit.
- **Client hub** (`/hub/...`): upcoming visits, quotes to approve, invoices
  to pay, and a request-more-work form that marks the services the client
  already has. One link per client; "Cancel old links" replaces it.
- **QuickBooks Online**: one way, CRM to QuickBooks. Sent invoices (same
  number), voids and money received go over; each record carries a fixed id
  so a retry can never make a second copy. Clients are matched by name or
  created. Deposit requests are not sent as sales; the deposit money goes
  over as an unapplied payment, as does any overpayment. **Refunds are not
  sent: enter those in QuickBooks by hand.** The connection token is stored
  encrypted. Nothing is ever read back from QuickBooks into the CRM.
- **Where it shows up**: client page Billing tab (invoices, credit, cards,
  hub link), job page Billing panel, visit page ("Billed on invoice #"),
  CRM Home money tiles.
- **Differences from the plan**: no `CrmHubToken` table (signed links
  instead, same as quotes); online payment is for the full balance only
  (part payments are logged by staff); refunds are not synced to QuickBooks.

## Phase 6 as built (reports and cross-sell flags)

- **No new tables.** Reports only read. The one thing the page stores is what
  the owner types in for marketing spend, kept in the existing settings table.
- **Reports** (`/admin/crm/reports`, owner only): six periods (this month,
  last month, this quarter, this year, last 12 months, last year), each
  compared with the same stretch before it. Money is before tax.
  - **Revenue**: sent invoices by invoice date, with a 12-month chart (hover,
    tap or tab to a column for its value, or switch to a table).
  - **Booked work**: scheduled visit value for the next 7, 30 and 90 days,
    visits waiting for a day, approved quotes with no job yet, and finished
    work not yet invoiced.
  - **Outstanding receivables**: aged from the due date (not due, 1 to 30,
    31 to 60, over 60 days late).
  - **Quote conversion**: quotes sent in the period: won, lost, still open,
    win rate.
  - **Recurring revenue**: active repeating jobs billed per visit, as an
    average month while in season. Fixed-price repeating jobs (a snow
    season) are shown as the contract total, not spread by month.
  - **Revenue per crew hour**: finished per-visit work divided by the crew
    time logged on it (people on site counted), by service type and by crew.
    Visits with no time logged are left out and the page says how many.
  - **Revenue per client**: average, the top ten, and how much of revenue
    the top five bring in.
  - **Lead source ROI**: new clients, quotes won, revenue, spend, dollars
    back per dollar spent and cost per new client, by lead source.
  - **Cross-sell gaps**: for each service, how many active clients have it
    and how many do not.
- **Where each number comes from.** While Invoices is on Jobber, revenue,
  receivables and revenue per client are read from the copy of Jobber's
  invoices; while Quotes is on Jobber, conversion is read from the copy of
  Jobber's quotes. Flip a switch and that number moves to CRM data, with the
  Jobber copy kept in as history so the chart and the comparisons with last
  year do not start over (history counts as past revenue, never as money
  owed; a quote still waiting in the old Jobber copy counts as not won). Booked
  work, recurring revenue and crew hours always come from CRM jobs, so they
  read low until Jobs is run from the CRM. The page says which is in use.
- **Cross-sell flags**: the client page Overview has an "Offer next" panel
  listing the services that client does not have yet, with a one-tap new
  quote. "Has" means an active job, or a visit in the last 18 months, in the
  CRM or in the work copied from Jobber (matched by the words in the title).
  Leads with no work and archived clients show no panel.
- **Limits worth knowing**: lead source revenue credits every client from
  that source, new or repeat, so it shows what a source keeps earning, not
  only first-year return. Money received (by payment date) is only shown
  once Invoices is on the CRM, because the Jobber copy has no payment dates.
  Jobber invoices that came across without a before-tax amount are counted
  with tax and the page says how many.

## Admin menu as built (after Phase 6)

- **Why**: the admin had 50 pages in one long list. They are now grouped so
  the menu shows nine lines when closed instead of fifty.
- **Layout**: Command Center and Notifications stay pinned at the top. Under
  them are seven categories that open and close: CRM, Operations, Accounts &
  Sales, Logs & Reporting, Management, Prestige Club, Website & Marketing.
  Each shows how many pages it holds while closed.
- **Behaviour**: the category of the page you are on opens by itself. A
  category you open or close by hand stays that way on that device (saved in
  the browser, nothing on the server). The phone drawer uses the same menu.
  The breadcrumb at the top shows the category.
- **Older tools (decision 11)**: Accounts, Job Pipeline and Crew Dispatch
  carry an "old" tag. When the Jobs switch in CRM Settings is set to CRM they
  leave the menu. The pages are not deleted and still open by their address;
  setting Jobs back to Jobber brings them back.
- **No page was moved, renamed or removed.** Only the menu changed. No tables
  or columns are added. A test fails if a page is ever left out of the menu,
  listed twice, or points at a page that does not exist.
- **Where things are**: one file, `components/admin/sidebar.tsx`. To move a
  page to another category, move its line.

## Messages to clients (from Phase 2 on)

Everything a client could receive goes through one outbox (`CrmOutbox`).

- **Test mode is the default.** In test mode the client receives nothing; a
  copy marked TEST goes to the owner. A message reaches a real client only
  when an owner has typed GO LIVE in CRM Settings *and* that module is
  switched to the CRM.
- Texts respect consent, STOP, and quiet hours (held until 8 a.m. Toronto
  time). Every text carries the business name.
- Each message has a key that can only exist once, so a retry or a second cron
  run never sends twice. Failures stay visible in Message Outbox.
- Automatic quote follow-ups are off until an owner turns them on and sets the
  days. They run once a day (10 a.m. in winter, 11 a.m. in summer).

## What I cannot verify from here (you have to)

- **Jobber field names.** I have no access to your Jobber account or its schema.
  The importer asks Jobber which fields exist and only requests those, and logs
  anything it could not read, but the first real import is the real test.
- **Twilio, Stripe, QuickBooks.** Built against their documented HTTP APIs and
  tested against stand-ins (a signed fake Stripe event, a pretend QuickBooks). None has been run against a live
  account. Each stays off until its keys are in Vercel and you switch it on.
- **Vercel plan.** I could not read which plan the site is on. By-the-hour
  reminders need a runner that fires more than once a day, which the free
  plan does not allow, so reminders go with the once-a-morning run (open
  question 12).
- **Photos on the job complete page** come from the crew app's Cloudinary
  uploads, which cannot be reached from the build sandbox. The page was
  checked with a completed visit that has no photos.

## Open questions (defaults are in use until you answer)

1. Who gets an office sign-in, and should office staff see dollar totals on the
   reports page? Default: no reports for office.
2. Invoice numbering: continue from Jobber's last number? Default: yes, the
   import records the highest Jobber number and CRM continues from it.
3. Payment terms and late fees? Default: due on receipt for one-off work, net 14
   for commercial, no late fee.
4. Deposit default on quotes? Default: none unless set on the quote.
5. Do residential snow contracts bill in installments (how many, which dates)?
   Default: owner sets the schedule per contract.
6. Twilio: is there already a Canadian number, and is it registered for
   business texting? Needed before any client text can go out.
7. QuickBooks: which income accounts map to lawn, exterior cleaning, snow,
   interlock and lights? Needed before the sync can post anything.
8. Should crew leads be able to see what a visit is worth? Default: no prices
   in the crew app.
9. Marketing consent for people who come in through the website form. Today
   the record is created with "Marketing emails: allowed", the same default as
   every other client, on the basis that an inquiry gives implied consent in
   Canada for six months. Review requests (Phase 4) are the first thing that
   honours this flag, and they are off by default. Keep that default, or
   require a tick box on the form?
10. Package quotes count toward "Waiting on clients" at their base amount
   until the client picks Good, Better or Best. Set a suggested package on the
   quote if you want the pipeline number to reflect it.
11. Email replies in the inbox. Pulling client emails into the conversation
   needs the email provider's inbound feature and a reply-to address on a
   subdomain (for example reply.prestigeviewservices.ca). Its documentation
   could not be reached from the build sandbox, so this was not built on
   guesswork. Default: emails go out from the inbox, replies arrive in the
   normal mailbox. Want inbound email added?
12. Which Vercel plan is the site on? On Pro, one added line makes the runner
   hourly and reminders can go out by the hour (and quiet-hour texts go at
   8 a.m. sharp instead of with the morning run). On the free plan they stay
   once a morning.
13. Deposits and HST. A deposit invoice here carries no HST; the tax is
   charged on the final invoice. Some accountants want HST collected on the
   deposit instead. Ask yours; the deposit line can be made taxable if so.
14. QuickBooks mapping. One product/service for everything, or one per
   service type (lawn, exterior, snow, interlock, lights)? Both are
   supported on Billing Setup; the default is one for everything.
15. Lead source return. Today a source is credited with everything its
   clients were invoiced in the period, new or repeat. Want a second view
   that counts only clients won in the period (pure new-business return)?
16. Reports for the office. Still owner only (question 1). Say the word if
   an office sign-in should see them, with or without dollar figures.
