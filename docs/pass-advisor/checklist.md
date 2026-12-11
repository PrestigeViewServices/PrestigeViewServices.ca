# Scout test checklist: the snow event advisor

About 20 minutes. Laptop first, then phone. **Scout sends nothing to anyone
by itself.** It never messages a customer, it never writes to Jobber or
QuickBooks, and crews see nothing until a person approves a plan. For the
first 3 events it is in shadow mode, so nothing can be published at all.

If a real storm is on while you test, skip the steps marked "skip in a real
storm".

## Before you start

- Vercel shows the deploy as Ready. This adds six new tables for Scout. No
  existing table or column is changed.
- Sign in to the admin as an owner, admin or manager.
- Open `/admin/pass-advisor`.

## Laptop

1. **Tabs.** The page shows six tabs: Today, Events, Routes, Settings,
   Scorecard, How it works. Each one opens.
2. **Today.** Each town (Petawawa and Pembroke) shows GO, STANDBY or STAND
   DOWN with a reason. The top of the page says when the plan was last
   updated.
3. **Refresh.** Tap Refresh. The "updated" time moves to now. Under "Station
   and weather feeds", each feed shows when it last answered. If one says it
   failed, tell me which one.
4. **Shadow mode.** A banner says Scout is in shadow mode and how many events
   are left. Under "Approve and publish" there is an explanation where the
   approve button would be.
5. **Settings.** Open Settings. Fleet fields that are blank show a FILL IN
   badge and the stand-in in use. Platinum shows a CONFIRM badge. Change one
   number in one section, save, and reload the page: the new number is still
   there. Change it back and save again.
6. **A value that is not allowed.** In Settings, type a value that makes no
   sense (a negative trigger, for example) and save. The page says what is
   wrong and nothing is saved.
7. **Routes.** Open Routes. The starting routes are listed with no stops yet.
   Type made-up stop counts on one route and save: the route's minutes change.
   Download the CSV and open it: the first line is the column names. Do not
   type addresses or customer names here. Routes are counts and times only.
8. **Events.** Open Events. With no event yet it says "No snow events yet."
   If Scout has opened one, open it: you see the plan Scout made and the form
   "What was actually done". Do not close a real event just to test.
9. **Scorecard.** Open Scorecard. Before the first closed event it says "No
   closed events yet." and what will appear.
10. **Print sheet.** From Today, tap "Print sheet". The sheet is white with
    black text and marked DRAFT. Tap Print. In the preview there is no menu,
    no sidebar and no buttons, and page 2 starts with crew assignments.
    Cancel the print.
11. **Copy.** Back on Today, tap "Copy for the group chat" and paste it into a
    note. It is plain text with no symbols or emoji.
12. **How it works.** Open the How it works tab and skim it. If anything in it
    does not match what you see, tell me the sentence.
13. **Measured snow (skip in a real storm).** On Today, under "Measured at
    the yard", save a made-up measurement. The plan is worked out again. Then
    tap Remove beside it so the made-up number is gone.

## Phone

14. **Today on the phone.** Open `/admin/pass-advisor`. Nothing scrolls
    sideways. The tabs slide left and right. Every button is easy to hit with
    a thumb.
15. **The log form.** If there is an event, open it from Events. The form
    fits the screen, the date and time fields open the phone's own picker,
    and Save is easy to reach. Do not close the event.
16. **Print sheet on the phone.** Open "Print sheet". The sheet fits the
    screen width and reads top to bottom.

## Crews (after shadow mode)

Do these on the first event after shadow mode ends, not today.

17. **Approve.** On Today, approve the plan. The page shows the version, the
    time and your name.
18. **Crew phone.** Sign in to `/crew` with a crew PIN. The Snow Event
    Dispatch shows on the home screen. Open it and tap "I read it".
19. **Tally.** Back on Today, that person shows as having read it.
20. **Log and close.** After the storm, fill in "What was actually done" on
    the event, save, and tap "Close event and show the review". The review
    appears and the dispatch is gone from the crew phone. Closing cannot be
    undone.

## Still working

21. **Crew app.** Open `/crew` on a phone and sign in with a crew PIN. With
    nothing published it looks and works exactly as before.
22. **Other admin pages.** Open the Command Center and one other page you use
    every day. They look the same, and printing one of them looks the same as
    before.
23. **Public site.** The home page loads as before.

## Good to know

- Scout checks the weather about once an hour by itself, on the hosting
  schedule. If the "updated" time on Today is more than a few hours old and
  nobody has opened the page, tell me: the schedule may not be running.
- The AI is optional. With no API key set it is off, and every word on the
  page is written by the rules. Nothing else changes.
- Scout plans on stand-ins until the fleet, routes and money are filled in.
  The plan lists what it assumed.

## What was not checked from the build machine

The pages could not be opened in a browser on the build machine. The log
form's reading of what you type has automated tests, and the code is
type-checked when it is pushed. These were not checked and are yours to
confirm with the steps above: the print preview in your browser (step 10),
the live weather feeds (step 3), the hourly schedule on the hosting plan, and
the AI's first real answer if you turn it on.

## If something is wrong

Tell me the page and what you saw. Scout only adds pages and tables, so
turning it off does not touch the crew app, the CRM or the public site.
