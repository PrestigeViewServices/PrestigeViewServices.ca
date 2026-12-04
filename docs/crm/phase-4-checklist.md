# CRM Phase 4 test checklist: reminders, wording and the inbox

About 25 minutes. Laptop first, then phone. **Nothing in this phase messages
a client until you switch an automation on AND messaging is live.** Out of
the box every automation is off and messaging is in test mode, so everything
below is safe to try: the client gets nothing and you get the TEST copy.

## Before you start

- Merge order: Phase 1, 2, 3, then this one. Vercel shows the deploy as
  Ready. Five tables and three columns are added; nothing is dropped.
- Use yourself as the test client, with your own mobile number, "Yes, can
  text" set on the client page, and a visit booked for tomorrow.
- Texting needs Twilio (step 12). Steps 1 to 11 work without it.

## Laptop

1. **Menu.** The CRM group now has Inbox and Reminders & Wording. CRM Home
   has an Inbox button.
2. **Everything starts off.** Reminders & Wording: the page says "Test only"
   and all five automations show Off.
3. **Type ON.** Under Visit reminders type "yes" and press Switch on: it
   refuses. Type ON: it switches on.
4. **Reminder times.** Change the first reminder to 72 hours and save. Open
   "Give a service type its own times", pick Snow, 24 and 12, Add. Snow now
   has its own row. Remove it again.
5. **Wording.** Under Wording pick "First visit reminder". Change "Hi" to
   "Hello": the preview on the right changes as you type. Add `{{nope}}` and
   save: it refuses and names the unknown field. Take it out and save. Then
   "Put the original wording back".
6. **Service-type wording.** Pick Snow in the second row of chips, change the
   text, save. Only snow visits use it; "General wording" is unchanged.
7. **Review link.** Paste your Google review link and save. A link that does
   not start with https:// is refused.
8. **Saved replies.** Add one called "Running late" with "Hi {{name}}, we
   are about 30 minutes behind." It appears in the list.
9. **Inbox from a client.** Open your test client, press Inbox. The
   conversation opens. Pick the saved reply: your first name is filled in.
   Send text. It appears in the timeline marked "Test only, the client did
   not get this" and you get the TEST copy (once Twilio or email is set up).
10. **Notes, email, assign, close.** Add an internal note (yellow, never
    sent). Send an email from the Email tab. Assign the conversation to
    yourself, close it, find it under Closed, reopen it.
11. **Morning reminder run.** The next morning (about 10 a.m.) Message
    Outbox shows a reminder for tomorrow's visit, marked Test only. It never
    appears twice for the same visit.

## Texting (after Twilio is set up)

12. **Connect the number.** Reminders & Wording, bottom panel: put the three
    Twilio keys in Vercel (never in chat or code), redeploy, then paste the
    webhook address shown there into the Twilio number's "A message comes
    in" setting. The panel says "all three are set".
13. **Text in.** Text "hello" to the business number from your phone. It
    shows in the Inbox within about 20 seconds, unread, under your client.
14. **C to confirm.** After a reminder for your test visit shows in the
    outbox, text "C". The schedule card and visit page show Confirmed.
15. **R to reschedule.** Text "R". The visit shows "Wants a new time", the
    conversation is flagged, the bell shows a notification and CRM Home
    shows "1 client wants a new time". Move the visit to another day: the
    flag clears on the visit, the conversation and CRM Home.
16. **STOP and START.** Text "STOP". The client page shows "Opted out of
    texts" and the inbox will not let you text them. Text "START": texts
    are allowed again. Both are in the client's Activity tab.
17. **Unknown number.** Text from a phone that is not on any client. The
    conversation says "Not a client yet"; search and link it to a client.

## Phone

18. **Inbox on the phone.** Open Inbox, open a conversation, send a reply
    and add a note. Nothing scrolls sideways.
19. **Crew app.** With On-my-way text switched on (type ON), press On my way
    on a test stop in `/crew`. The outbox shows the on-my-way text (Test
    only). Pressing it twice does not write it twice.
20. **Job complete.** With Job complete message on, finish the stop with a
    photo. The outbox shows the message with a link. Open the link on your
    phone: it shows what was done and the photo, with no prices. Change the
    last few characters of the address: "This link is no longer valid".
21. **Quiet hours.** After 8 p.m., send a text from the inbox. The outbox
    shows it waiting; it goes out with the next morning's run (about
    10 a.m.), never overnight.

## Going live (only when you are ready)

- Messaging goes live in CRM Settings (type GO LIVE). Reminders, on-my-way
  and job complete follow the **Jobs** switch; inbox replies follow the
  **Inbox** switch. An automation reaches clients only when its own switch
  is on, messaging is live and its module is on the CRM.
- To stop everything at once: switch messaging back to test mode.

## Known limits in this phase

- Reminders go with the once-a-morning run, not to the hour (PLAN.md, open
  question 12).
- Client replies by email arrive in your normal mailbox, not the inbox
  (open question 11). Use "Log an email or text that came in somewhere
  else" on the conversation to keep the record complete.
- Invoice and overdue reminders have their switch and wording here but only
  start working with invoices in Phase 5.
