# CRM Phase 2 test checklist: requests and quotes

About 20 minutes. Laptop first, then phone. **Nothing here can reach a real
client**: messaging starts in test mode, where the client gets nothing and a
copy marked TEST goes to you.

## Before you start

- The Phase 1 pull request is merged first, then this one. Vercel shows the
  deploy as Ready. New tables are added during the deploy; nothing is dropped.
- In Vercel, add `CRM_LINK_SECRET` (a long random value) and redeploy. It
  signs the private quote links. Pick it once: changing it later cancels every
  link already sent.
- Use yourself as the test client: add a client with your own email and cell.

## Laptop

1. **Menu.** The CRM group now also has Requests, Quotes, Price List and
   Message Outbox. Command Center, Game Plan and `/crew` still work as before.
2. **Price list.** Price List, add "Weekly lawn mowing" at 55.00 with a cost of
   24.00. It shows a margin badge. (Costs and margins show for owner sign-ins
   only.) If the Jobber import has run, "Copy from Jobber" brings your Jobber
   products in once; pressing it again adds no duplicates.
3. **Request by hand.** Requests, New request, pick yourself, tick a service,
   save. It shows as New. Set an assessment date: the status moves to
   Assessment scheduled.
4. **Start a quote.** On the request press "Start a quote". Add two lines from
   the price list, set one to "Optional add-on", then add three lines as
   Package Good, Better and Best. The total updates as you type.
5. **Unsaved guard.** Change a price and do not save. The Send panel goes dim
   and says to save first. Save: it unlocks.
6. **Discount and deposit.** Set 10% off and a 25% deposit. Check the math:
   discount comes off before HST, HST is 13% of the taxable lines, deposit is a
   share of the total.
7. **Send in test mode.** Tick Email and Text, press Send quote. The result
   says the client received nothing and a copy went to you. Check your inbox
   and phone: both copies are marked TEST. Message Outbox lists both.
8. **Preview.** "See what the client sees" opens the client page with a yellow
   staff-preview banner. The quote still shows as not opened.
9. **Settings.** CRM Settings shows "Messages to clients: Test mode" with a
   readiness list. Leave it in test mode.

## Phone

10. **Open the link as the client.** Copy the client link from the quote, send
    it to yourself, and open it in a private browser tab (not signed in).
    No site menu, no chat bubble, just the quote. Within about 30 seconds the
    quote on your laptop shows "opened" and you get an alert.
11. **Choose and sign.** Pick a package, tick the add-on: the total changes.
    Press Approve with no signature: it asks you to sign. Type your name, sign
    with your finger, approve. You see a thank-you with the deposit amount.
12. **Back on the laptop.** The quote shows Approved with your name, the time,
    the package and the signature image. The Activity list shows each step.
13. **Convert.** Press "Convert to job". You land on the job with exactly the
    lines the client chose. The request it came from now shows Converted.
    Scheduling the job comes in Phase 3.
14. **Request changes.** Send a second quote to yourself, open it on the phone
    and use "Request changes". The laptop shows the note at the top of the
    quote in amber. Until you edit and re-send, the client sees it read-only.
15. **Cancel links.** On any sent quote press "Cancel links", then reload the
    client page on the phone: "This link is no longer valid".
16. **Layout.** Requests, Quotes and Price List show as cards on the phone.
    Nothing scrolls sideways. The quote builder works with one thumb and the
    Save bar stays at the bottom.

## Do not do yet

- **Do not type GO LIVE** in CRM Settings until Twilio is registered for
  business texting and you have read a full set of TEST copies. From that
  moment, sending a quote reaches the real client.
- **Do not switch Requests to the CRM** until you want the website forms to
  change. That switch replaces the form on all five quote pages at once and
  new leads stop going to the old lead inbox. Hand back to Jobber reverses it
  immediately.
- **Do not turn on automatic follow-ups** until you have set the days and read
  the wording in a TEST copy. They are off by default.
- Deposits are shown on the quote but not collected yet. Card payments arrive
  in Phase 5; until then take deposits by e-transfer.
