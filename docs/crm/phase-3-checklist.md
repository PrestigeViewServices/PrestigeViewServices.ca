# CRM Phase 3 test checklist: jobs, schedule, routes and the crew app

About 25 minutes. Laptop first, then phone, then one crew phone. **No client
is contacted by anything in this phase.** A crew only sees a visit after you
press "Send to crew app" for that day.

## Before you start

- Merge order: Phase 1, then Phase 2, then this one. Vercel shows the deploy
  as Ready. New tables and columns are added during the deploy; nothing is
  dropped.
- Use a test crew with a PIN you know (Game Plan, Team) and yourself as the
  test client. Do not use a real crew's day for the first run.
- Jobber is untouched. The "Jobs" switch in CRM Settings stays on Jobber
  until you decide otherwise.

## Laptop

1. **Menu.** The CRM group now also has Jobs, Schedule and Routes. Command
   Center, Game Plan and `/crew` still work as before.
2. **One-off job.** Jobs, New job, search yourself, pick the property, title
   "Test window cleaning", add a line from the price list, set a visit date
   of today, a crew and a time window, save. The job page lists one visit.
3. **Repeating job.** New job, "Repeats", every week, first visit next
   Monday, save. The message says how many visits were added (about ten
   weeks ahead). Change it to every two weeks and save: the future visits
   re-space themselves.
4. **Blank title.** Clear the title and save. It refuses with "Give the job a
   title" and nothing changes.
5. **Schedule, week view.** Each visit is a card coloured by division. Drag
   one to another day. Refresh the page: it stayed.
6. **Day view.** One column per crew. Drag a visit from one crew to the
   other, then drag one above another to change the order.
7. **Unscheduled.** Drag a visit into the Unscheduled panel, then back onto a
   day. Create a job with no visit date: it waits in Unscheduled.
8. **Month, list and map.** Each opens. The crew and division filters narrow
   all of them. On the map, pins are numbered in stop order.
9. **Routes.** Open Routes for today. Each crew shows stops, driving distance
   and time, km per stop, share of the day spent driving, and booked dollars
   per crew hour. Press "Best order": the stops reorder and the distance does
   not go up. Use the arrows to change the order by hand, then "Save order".
10. **Yard.** CRM Settings, "Routes and job costing": enter the yard address
    and a labour rate. Routes now start and end at the yard.
11. **Send to crew app.** On the day view press "Send to crew app". The
    message says how many visits went to how many crews. Game Plan for that
    crew now shows those stops. Any stop you typed in by hand is still there.
12. **Change after sending.** Move one sent visit to another crew on the day
    view. That crew's game plan updates; the first crew's stop is gone.
13. **Visit page.** Open a visit. Change a line price and save: the job's
    other visits keep the old price. Add time by hand (start, end, people).
14. **Job costing.** On the job page, the costing panel shows earned so far,
    crew time, revenue per crew hour and what is left after labour.
15. **Close and reopen.** Close a repeating job: its future visits are
    cancelled and the editor goes read only. Reopen it: future visits are
    booked again.

## Phone (staff)

1. Open Schedule. Week view stacks the days; nothing scrolls sideways except
   the filter chips.
2. Tap a visit. A sheet opens: change the day and crew, press Move. The card
   moves.
3. Tap a visit, "Take off the schedule". It moves to Unscheduled.
4. Open Routes, reorder with the arrows, Save order.
5. Open a job and a visit page: every field is reachable with a thumb and
   Save works.

## Crew phone

1. Sign in at `/crew` with the test crew's PIN. Today's sent visits are on
   the route with address, time window, service and notes. **No prices
   anywhere.**
2. Open a stop, press "On my way", then "Start job". Both show the time.
3. Tick a checklist item. On the laptop, the visit page shows "In progress",
   the clock running and the tick with the crew member's name.
4. Press Done, add a photo. On the laptop the visit is Completed, the photo
   is on the visit page and the clock has stopped.
5. On another stop press Skip and type a reason. On the laptop that visit is
   back in Unscheduled marked Skipped with the reason, ready to rebook.
6. On the laptop mark a different visit complete. Refresh the crew phone: it
   shows as done.
7. Points: the stop-done points land as before. The optional "checklist
   fully ticked" rule is off until you turn it on in Game Plan, Points.

## Known limits

- Distances and drive times are estimates (straight line plus a road
  allowance at 40 km/h). Use them to compare days, not to promise arrival
  times.
- Map squares come from OpenStreetMap. If they fail to load, the pins and
  route line still draw.
- Sending a day to the crew app is a button, not automatic. That is on
  purpose until you trust the schedule.
- Nothing is invoiced yet. Completed visits wait for Phase 5.
