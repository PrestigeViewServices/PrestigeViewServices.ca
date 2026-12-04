# CRM Phase 5 test checklist: invoices, payments, client hub, QuickBooks

About 35 minutes. Laptop first, then phone. **Nothing in this phase reaches
a client or QuickBooks until you switch it on.** Out of the box:

- Invoice emails and texts are tests that go to you, not the client
  (messaging is in test mode and Invoices is still on Jobber).
- Overdue reminders and payment receipts are off.
- The QuickBooks sync is off and not connected.
- Card payment is off until the Stripe keys are in Vercel.

**Do not bill the same work in Jobber and here.** Until you flip Invoices to
the CRM, use this on yourself as a test client only.

## Before you start

- Merge order: Phase 1, 2, 3, 4, then this one. Vercel shows the deploy as
  Ready. Five tables and four columns are added; nothing is dropped.
- Use yourself as the test client, with one finished visit that has a price
  on it (mark a test visit complete from its page).
- Card payment needs Stripe (step 17). QuickBooks needs an Intuit app (step
  20). Steps 1 to 16 work without either.

## Laptop

1. **Menu.** The CRM group now has Invoices, Payments and Billing Setup.
   CRM Home has four money tiles: Owed to you, Past due, Done not invoiced,
   Draft invoices.
2. **Billing Setup (owner only).** Open it. Set days to pay for homes and
   businesses, the past-due reminder days, and your payment instructions
   (for example where to send an e-transfer). Save. The page shows Jobber's
   highest invoice number: invoices here are always numbered above it.
3. **Invoice one visit.** Open your finished test visit. Press "Invoice
   this visit". A draft opens with the visit's lines, HST at 13% on taxable
   lines, and the due date from your terms.
4. **Edit the draft.** Change a price, add a line with HST unticked, save.
   Totals update. A draft can be changed or deleted; nobody has seen it.
5. **Send it (test).** Press Send invoice with Email ticked. The blue note
   says it is a test. Message Outbox shows it as "Test only" and you get the
   TEST copy. The invoice now says Awaiting payment and is locked.
6. **Client link.** On the invoice, copy the client link and open it in a
   private window. It shows the invoice, the amount due and your payment
   instructions. Change the last few characters of the address: "This link
   is no longer valid".
7. **Part payment.** Record a payment for less than the balance (cash).
   The invoice says Partly paid and shows what is left.
8. **Too much.** Record an e-transfer for more than what is left. The
   invoice says Paid, and the extra shows as client credit on the client's
   Billing tab.
9. **Future date refused.** Try to record a payment dated tomorrow: it
   refuses.
10. **Refund (owner).** Under a payment press "Record a refund", enter an
    amount and a reason. It shows in red in the payments list and under
    Payments, Refunds. This only records it: send the money back yourself.
11. **Use credit.** Make another invoice for the same client and mark it
    as sent. The Balance panel offers "Use $X on this invoice". Press it:
    the credit comes off the invoice and off the client's credit.
12. **Void.** On a sent invoice with no payments, type a reason and press
    Void invoice. It says Void, keeps its number, and its visits can be
    invoiced again. An invoice with payments refuses until they are refunded.
13. **Batch.** Mark two or three test visits complete for different clients.
    Invoices, "Ready to invoice": each client is listed with the total. Tick
    them and press Make drafts. One draft per client; nothing is sent.
14. **Deposit.** Open a job. Billing, "Ask for a deposit", enter 100. A
    deposit invoice is drafted with no HST. Mark it sent and record the
    payment: the client now holds $100.00 credit, ready for the final
    invoice. (Ask your accountant how they want deposits and HST handled.)
15. **Payment schedule.** Open a fixed-price job (a snow contract). Billing,
    "Split into scheduled payments": 4 payments from a date, Fill, Save.
    Four rows appear. Press "Invoice now" on one: a draft opens for that
    payment. The others turn into drafts on their own, 7 days before each
    date, and the bell tells you. They are never sent for you.
16. **Client hub.** Client page, Billing tab, "Client hub link". Open it in
    a private window: upcoming visits, quotes waiting, invoices to pay, and
    "Need something else done?" with "You have this" on services they
    already get. Tick one and press Ask for a price: it lands in Requests.
    "Cancel old links" makes every earlier link stop working.

## Card payments (after Stripe is set up)

17. **Keys.** In Vercel add `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET`
    (never in chat or code) and redeploy. Use Stripe's test keys first.
    Billing Setup shows the webhook address to add in Stripe, with these
    three events: `payment_intent.succeeded`, `checkout.session.completed`,
    `charge.refunded`. The panel then says card payments are on.
18. **Pay by card.** Open an invoice's client link. Press Pay, tick "Save
    this card", use Stripe's test card 4242 4242 4242 4242. Within a few
    seconds the invoice says Paid and the payment shows as Card.
19. **Card on file.** On another invoice for that client, "Card on file"
    offers to charge the saved card. Refund a card payment in the Stripe
    dashboard: it records itself here.

## QuickBooks (after the Intuit app is set up)

20. **Connect.** In Vercel add `QBO_CLIENT_ID` and `QBO_CLIENT_SECRET` (and
    `QBO_ENV=sandbox` to try it on a test company first). In the Intuit
    app, add the redirect address shown on Billing Setup. Press Connect
    QuickBooks and approve.
21. **Map.** Pick the product/service for invoice lines (one per service
    type if you want) and the two tax codes: HST and exempt. Save.
22. **Switch off Jobber's QuickBooks sync first** if Jobber is still
    sending invoices there, or the same sale can land twice.
23. **Switch on.** Type ON. Press Sync now. A sent test invoice and its
    payment appear in QuickBooks with the same number and total. Press Sync
    now again: nothing is sent twice. Anything QuickBooks refuses shows in
    red on that invoice with the reason.

## Phone

24. **Invoices on the phone.** Open Invoices, open one, record a payment.
    Nothing scrolls sideways.
25. **Pay page and hub on the phone.** Open both client links on your
    phone. Big text, one clear amount, nothing scrolls sideways.
26. **Crew app unchanged.** Sign in at `/crew` with a PIN. Crews still see
    only their own day, and no prices or invoices.

## Going live (when you are ready, not before)

- CRM Settings: messaging live (type GO LIVE) and Invoices switched to the
  CRM. From then on Send invoice reaches the client, and the client page
  counts what is owed from here instead of from Jobber.
- Reminders & Wording: switch on "Overdue invoice reminders" and "Payment
  receipts" if you want them (type ON for each).
- Stop invoicing that work in Jobber the same day.

## What was not checked from the build machine

Real Stripe, real QuickBooks and real email or text delivery. Each was
built to the provider's documented API and tested here against stand-ins
(165 automated tests, plus a click-through of every screen with made-up
clients). Steps 17 to 23 are the first real run: do them with test keys and
a sandbox company before the real ones.
