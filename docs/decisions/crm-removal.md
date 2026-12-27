# CRM switched off

The owner asked: "remove the crm side of things from the app and website". The standing rule is to hide unused tabs, redirect old links and delete no data.

So the CRM is switched off, not deleted. One line decides it: `CRM_ENABLED` in `lib/crm/enabled.ts`. No table, column, migration, record or CRM source file was removed.

## What is off

- **Menu.** No CRM category and no CRM page in the sidebar, the phone menu, the breadcrumb or the account page. Crew Dispatch, Job Pipeline and Accounts are plain pages again, without the "old" mark, because nothing replaces them now.
- **Pages.** Every address under `/admin/crm` sends a signed-in person to the Command Center (`app/admin/crm/layout.tsx`). Signed out, it still goes to the sign-in page.
- **Actions.** Every CRM button action refuses in `requireCrm` (`lib/crm/access.ts`). Every `/api/admin/crm` route answers 410.
- **Messages.** `queueMessage` adds nothing and `deliverDue` sends nothing (`lib/crm/messaging.ts`). This covers reminders, on my way, visit complete, review requests, invoice reminders and receipts.
- **Invoices and jobs.** No instalment invoice is drafted and no repeating job gets new visits.
- **PVS Dispatch.** `callBridge` in `lib/dispatch-bridge.ts` makes no call.
- **QuickBooks.** `syncQbo` makes no call, and connecting is refused.
- **Website form.** Always the Aurora form, whatever the saved setting says.

## What other parts of the site use

| Part of the site | What it uses | What we did |
| --- | --- | --- |
| Pass Advisor (Scout) | No CRM table and no Jobber copy. Only its own Snow tables, the shared activity log (`lib/crm/activity.ts`) and a few shared screen pieces in `components/admin/crm`. | Those files stay. Nothing else needed. |
| Prestige Club referrals (`lib/referrals.ts`) | The client list (`Customer`), to refuse credit for a friend who is already a client. | The daily Jobber copy keeps running, so the list stays current. |
| Job Pipeline | `Customer` and `Property`, when a lead becomes a job. | Works as before. |
| Private client pages (`/hub`, `/pay`) | Invoices copied from Jobber. | Same daily copy, so an invoice paid in Jobber stops showing as owing. |
| Crew app and Game Plan | A stop sent from a CRM visit updates that visit, its time clock and checklist points. | Still works for stops already sent. The client gets no message. No new day is sent from the CRM. |
| Leads Inbox, winter reservations, reviews, marketing, site settings, `jobber-sync` | Nothing in the CRM. | Untouched. |

The daily run at `/api/cron/crm` now does one thing: step 3, `cronJobberImport`. It reads Jobber, writes nothing to Jobber and messages nobody. It does nothing at all unless the first import was once run by hand.

## Links customers already have

| Address | With the CRM off |
| --- | --- |
| `/q` quote | Opens. The client can still approve or ask for changes. The answer is saved on the quote, added to the Leads Inbox, and the owner gets an alert with how to reach them. Opening it no longer alerts anyone. |
| `/pay` invoice | Opens and takes card payments as before. The Stripe webhook records the payment and puts a note on the Notifications page. We send no receipt of our own. |
| `/hub` client page | Opens. A request for more work goes to the Leads Inbox. |
| `/v` visit page | Opens, view only. |
| Old request form (`/api/crm/request`) | Still accepted. It goes to the Leads Inbox and the owner is alerted. |
| Texts to our number (`/api/crm/twilio`) | STOP and START are recorded as before. Any other text is kept and shown on the Notifications page. No automatic answer. |

## Checks for the owner (read only)

Production data was not looked at. These show whether anything was still in use:

```sql
-- Settings: was any part live?
select key, value from "CrmSetting" where key like 'module.%' or key in ('messaging.mode', 'dispatch.tasks');
-- Invoices made here (not in Jobber) that still have money owing
select number, status, "totalCents" - "paidCents" as owing_cents, "dueDate" from "CrmInvoice"
 where "jobberInvoiceId" is null and status in ('sent', 'partial');
-- Quotes a client could still approve
select number, status, "sentAt" from "CrmQuote" where status in ('sent', 'viewed');
-- Messages that were waiting. They stay where they are and are not sent.
select kind, count(*), min("sendAfter") from "CrmOutbox" where status = 'queued' group by kind;
-- Crew stops not done yet that came from the CRM
select count(*) from "GamePlanStop" where "crmVisitId" is not null and status = 'PENDING';
```

## Bringing it back

1. Run the "messages that were waiting" check above. Those rows go out on the first daily run after the switch, if messaging is live. Cancel any that are out of date first.
2. Set `CRM_ENABLED` to `true` in `lib/crm/enabled.ts` and deploy.
3. `tests/crm-off.test.ts` and the menu counts in `tests/admin-menu.test.ts` describe the off state and will fail. Update them in the same change.

Requests that arrived while it was off are in the Leads Inbox, not in CRM Requests.
