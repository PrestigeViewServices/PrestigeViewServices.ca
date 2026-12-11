# Scout: how it works

Scout is the snow event advisor in the admin, at `/admin/pass-advisor`. It
watches the weather for Petawawa and Pembroke, and for each town it says GO,
STANDBY or STAND DOWN, how many passes, when to report and roll, who drives
what, and whether to salt.

The same guide is in the admin under Scout, on the "How it works" tab.

## Five things to know first

1. **Rules decide. You approve.** Every number and every call comes from the
   rules in Settings. Crews see nothing until a person approves the plan.
2. **Scout never messages a customer.** It writes drafts. You copy one, check
   it, and send it yourself.
3. **The first 3 events are shadow mode.** Scout plans, you run the storm your
   own way and log what you did, and the app shows the differences. Nothing
   can be published to crews until those events are closed.
4. **FILL IN values are stand-ins.** Where a setting is blank, Scout uses a
   cautious guess and tells you. Times and costs built on a guess are only as
   good as the guess.
5. **The background check depends on the hosting schedule.** Scout is set up
   to check about once an hour by itself. It also checks when you open the
   Today page and the plan is stale, and whenever you tap Refresh.

## Before the first storm

### Settings

Open the Settings tab. It is split into sections (service tiers, times, event
rules, fleet, money and so on). **Each section has its own Save button**, so
change one section, save it, then move on. If a value is not allowed, nothing
in that section is saved and the page says what to fix. Each section also has
a button to put it back to its starting values.

Two badges show what still needs you:

- **FILL IN**: the field is blank. Scout is using a stand-in. The starting
  stand-ins are 3 minutes per driveway, a blower depth limit of 30 cm in dry
  snow, 25 cm in average snow and 15 cm in wet snow, and a 12 hour shift.
- **CONFIRM**: the value is a starting value nobody has confirmed. Platinum
  starts at a 3 cm trigger and is marked this way. Check it, tick "confirmed",
  and save.

Fill in the fleet first (blower depth limits, longest shift, operator cost per
hour, fuel cost per hour for each tractor), then the money section. Until
then the plan lists what it had to assume, and the cost line says what is not
counted.

Two settings in the Ice and salt section are worth a look before winter:

- **Smallest amount in one hour that counts as freezing rain** (starts at
  0.1 mm). Forecasts often show a trace of drizzle on a cold night, and hour
  after hour those traces used to add up to a salt call. An hour with less
  than this is left out. Set it to 0 to count every trace.
- **Winter season starts** (starts at 08-01, August 1). Reservations made on
  or after this date count for this winter's salt list. Older ones are last
  winter's and are left off.

### Routes

Open the Routes tab. Routes are **counts and times only**: how many driveways
of each tier, kilometres, and minutes. Never type an address or a customer
name there.

By hand: use "Add a route", fill in the name, the unit, the town, the route set,
the stops per tier, the kilometres, and either the minutes per driveway or the
total minutes for the whole route. If you type a total, the total wins.

By CSV: download the CSV, edit it in a spreadsheet, and import it. The columns
are:

```
Route name,Unit,Town,Route set,Platinum stops,Gold stops,Silver stops,Bronze stops,Km,Avg minutes per driveway,Total route minutes,Breakdown
```

A made-up example row:

```
Made-up loop,TR1,Petawawa,Gold + Platinum,4,10,0,0,12.5,4,,no
```

Route set is "Platinum only", "Gold + Platinum" or "Silver + Bronze".
Breakdown is "yes" for a route in the breakdown set and "no" for a normal
route. When you import, tick "Replace all routes with this file" to replace
everything. Left unticked, the routes in the file are added to the ones
already there. If any row has a mistake, nothing is imported and each mistake
is listed with its line number.

## Running an event, start to finish

1. **Watch.** The Today tab shows each town as GO, STANDBY or STAND DOWN, with
   the reason. When the forecast for a town reaches a service trigger, on the
   likely number or the high estimate, Scout opens a snow event by itself. You
   do not create one.
2. **GO.** Read the passes. Each one shows Report (operators at the yard),
   Roll (wheels moving) and Finish. A pass that will finish after the morning
   deadline is marked late.
3. **Measure.** Go out with a ruler and type the depth under "Measured at the
   yard", then "Save measurement". Measured always beats forecast: the plan is
   worked out again from your number.
4. **Breakdown.** If a tractor goes down, tap "is down" beside it under
   "Breakdown switch". The plan moves to the breakdown routes. Tap "is back"
   when it is fixed.
5. **Mark passes done.** Tap "Mark done" on a pass when it is finished, so the
   plan does not schedule it again.
6. **Approve.** Under "Approve and publish", approve the plan. Crews see it
   from that moment. Scout refuses when the event is in shadow mode, when a
   newer plan exists than the one you were looking at, or when the plan has no
   passes. If the plan changes after you approve, the page says so and you
   approve again: that makes a new version.
7. **Copy and print.** "Copy for the group chat" gives the dispatch as plain
   text. "Print sheet" gives a two page sheet: page 1 is status, weather, pass
   plan and times, page 2 is crew assignments, salting list, safety notes and
   risks. The money section is not printed. A sheet that was never approved is
   marked DRAFT.
8. **Crews read it.** The crew app shows the Snow Event Dispatch on the home
   screen. Each person taps "I read it". The Today tab shows how many have,
   out of the whole crew, and lists their names. A new version asks everyone
   to read it again.
9. **Customer messages.** Under "Customer message drafts", copy the message
   for a town and package, check it, and send it your usual way. During quiet
   hours (11:00 p.m. to 7:00 a.m. unless you change them) the draft says not
   to send before the end of quiet hours.
10. **Log what was done.** After the storm, open the Events tab, open the
    event, and fill in "What was actually done": measured snow, when the last
    Gold or Platinum driveway was cleared, each pass, real minutes per route,
    missed stops, complaints, damage, salt, and on-call and salt revenue.
    Leave a field blank if you do not know it. You can save and come back.
11. **Close.** Tap "Close event and show the review". This cannot be undone.
    The event leaves the crew app, the log is locked, and the review appears:
    forecast against measured, whether Gold and Platinum made the deadline,
    and the list of differences between the plan and what you did.
12. **Scorecard.** The Scorecard tab adds up the closed events: how often Gold
    and Platinum were clear by the deadline, how far off the forecast was, and
    the cost and revenue per event.

## What Scout learns

When you close an event, Scout looks at the real route minutes you logged.
Once a route has real times from at least two closed events, Scout works out
minutes per driveway from the middle value of the last five and saves it on
the route. The event page lists every route it changed, from what to what. A
route with a total typed in keeps using the total.

The cost on the review is the planned cost from the last plan before the
event was closed. It is not payroll.

## Shadow mode

For the first 3 events (you can change the number in Settings), Scout only
plans and compares. The Approve button is replaced by an explanation, the
print sheet is marked DRAFT, and crews see nothing. Run the storm your way,
log it, close it, and read the differences. After those events are closed,
new events can be approved and published.

## Where the weather comes from, and how often

- **Forecast models**, through Open-Meteo: the Environment Canada model as the
  main source, the European model (ECMWF) as the second opinion, and the US
  model (GFS) as the back-up.
- **Environment Canada's own forecast and warnings** for Petawawa and
  Pembroke.
- **Environment Canada alerts** for the area around both towns.
- **A weather station reading** from the Environment Canada station between
  the two towns, with Petawawa airport as the back-up.

How often: every 3 hours, and every hour once an event is within 12 hours.
You can change both in Settings. The Refresh button pulls everything now, but
no feed is asked twice within about 5 minutes. The Today tab shows when each
feed last answered. If a feed is down, Scout plans from what it last got and
says so.

The hourly check runs on the hosting schedule. If the schedule is not
running, nothing is lost: Scout checks again when someone opens the Today tab
or taps Refresh. It just will not alert you by itself.

When the plan changes in a way that matters, and a town is on GO or STANDBY
or just was, Scout puts a line in the admin notifications and sends the owner
alert (email and text, where those are set up).

## What the AI does and does not do

The AI is optional. It is on only when an API key is set on the server.

- It **rewrites words**: the plain-language explanation of the plan and the
  customer message drafts.
- It **never decides anything**. Status, passes, times and the salt call all
  come from the rules before the AI is asked.
- It is sent a **numbers-only fact sheet**: no customer names, no addresses,
  no salt list.
- On that fact sheet routes are named by unit and set ("TR1 Gold + Platinum",
  a breakdown route by its slot, walkways by town), never by the name you
  typed for them. Your own dispatch still shows the names you typed.
- Its text is **checked against the plan**. If it contains a number that is
  not in the plan, the text is thrown away and the rule-written words are
  shown instead.
- If the AI is off, slow or down, Scout works the same with the rule-written
  words.

## Limits to keep in mind

- Scout does not write to Jobber or QuickBooks, and it does not send email or
  texts to customers.
- The salting list comes from this winter's reservations with the salt
  add-on. It shows street addresses only, in the admin and on the crew sheet.
- The forecast can be wrong. That is why measured snow always wins, and why
  the first events are shadow mode.
- A long salting list can push the printed sheet onto a third page.
