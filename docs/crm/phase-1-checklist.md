# CRM Phase 1 test checklist: clients and properties

About 15 minutes. Do the laptop part first, then the phone part. Nothing here
sends a message to a customer or changes anything in Jobber.

## Before you start

- The pull request is merged and Vercel shows the deploy as Ready. The new
  database tables are added during that deploy; nothing existing is dropped.
- Sign in at `/admin` with your own sign-in.

## Laptop

1. **Menu.** A CRM group shows in the sidebar: CRM Home, Clients, CRM Settings.
2. **Old pages still work.** Open Command Center, Game Plan and `/crew` (PIN
   login). All behave as before.
3. **Add a client.** Clients, New client. Try saving with nothing filled in:
   you get a red message and what you typed stays put. Then enter a name, a
   phone, a real street address in Petawawa, and save. You land on the client
   page.
4. **Map pin.** On the Properties tab the address shows a pin, or "No map pin"
   if the address is not in the address table. If none, edit the property and
   type the coordinates, or do step 13 on your phone.
5. **Edit.** Change the phone number. The Activity tab shows the old and new
   number, your sign-in and the time.
6. **Second property, contact, note.** Add another property, add a spouse or
   tenant under Other contacts, add a note and pin it. The pinned note shows at
   the top of the client page.
7. **Search.** On Clients, search by part of the street address, then by the
   last four digits of the phone. Both find the client.
8. **Saved view.** Filter to Leads, save the view with a name, reload. The view
   is still there as a chip.
9. **Text consent.** Messages tab. Set consent to "Yes" with no reason: it
   refuses. Add how they agreed: it saves, and the Activity tab shows it.
10. **Export.** Clients, Export. A CSV downloads and opens in Excel or Numbers.
11. **Jobber import.** CRM Settings, Jobber import, Start. Leave the tab open
    until it finishes (it can be paused and resumed). Then check:
    - the client count is close to Jobber's;
    - open three clients you know: name, phone, email, properties are right,
      and the Work tab lists their quotes, jobs, visits and invoices;
    - press Start again: the counts do not double;
    - a client that came from Jobber has its Jobber fields locked on the edit
      screen (grey, with a note), while tags, notes and access notes can be
      edited.
    If the import stops with a warning, send me the warning text. It never
    writes to Jobber.
12. **Office sign-in.** Sign-ins page, add a sign-in for a test email. It shows
    as Office. Sign in as that person in a private window: Clients works; the
    Sign-ins page, CRM Settings, Import and Export say "Owner sign-in needed";
    there is no Archive button. Remove the test sign-in afterwards.

## Phone

13. **Pin from the driveway.** Open a client, Properties, edit, "Use my
    location", save. The pin is stored and marked as set by hand.
14. **Layout.** Clients list shows as cards, nothing scrolls sideways, the
    tabs on a client page swipe. Call, Text and Email open the phone's own
    apps.
15. **Photo.** On a property, add a photo from the camera. It appears under the
    property. (Needs the Cloudinary keys that the site already uses.)
16. **Live update.** With the client open on your laptop, add a note from the
    phone. It shows on the laptop within about 30 seconds without reloading.

## Do not do yet

- Do not switch the Clients module to CRM in CRM Settings until the import
  numbers match and you have used the client pages for a week. While it says
  Jobber, Jobber is still where client details are changed.
