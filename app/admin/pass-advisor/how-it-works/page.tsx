import { PageHeader, Panel } from "@/components/admin/page-header";
import { SCOUT_ROLES, clockWords } from "@/components/admin/pass-advisor/events-bits";
import { requireRole } from "@/lib/auth";
import { SCOUT_NAME } from "@/lib/pass-advisor/brand";
import { STAND_INS } from "@/lib/pass-advisor/defaults";
import { ROUTES_CSV_HEADER } from "@/lib/pass-advisor/routes-csv";
import { RUN_FIXED } from "@/lib/pass-advisor/run-shared";
import { ROUTES_CSV_EXAMPLE_ROW } from "@/lib/pass-advisor/settings-form";
import { getConfig } from "@/lib/pass-advisor/server/store";
import { TOWNS } from "@/lib/pass-advisor/types";
import type { Config } from "@/lib/pass-advisor/types";

export const dynamic = "force-dynamic";
export const metadata = { title: "How the snow advisor works" };

/**
 * The owner's guide, on a page. The same content as docs/pass-advisor/README.md,
 * except that the numbers here (shadow events, deadline, quiet hours, how often
 * the weather is pulled, the stand-ins) are read from the saved settings, so
 * the page stays true when a setting changes.
 */

type Item = { lead?: string; text: string };
type Block =
  | { kind: "p"; text: string }
  | { kind: "steps"; items: Item[] }
  | { kind: "points"; items: Item[] }
  | { kind: "code"; label: string; text: string };
type Section = { id: string; title: string; subtitle?: string; blocks: Block[] };

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
/** "every hour", "every 3 hours", "every 90 minutes". */
const every = (minutes: number) => {
  if (minutes === 60) return "every hour";
  return minutes % 60 === 0 ? `every ${count(minutes / 60, "hour", "hours")}` : `every ${count(minutes, "minute", "minutes")}`;
};

function guide(config: Config, aiOn: boolean): Section[] {
  const name = SCOUT_NAME;
  const rules = config.rules;
  const shadowN = rules.shadowEvents;
  const deadline = clockWords(rules.clearBy);
  const quiet = `${clockWords(rules.quietHours.start)} to ${clockWords(rules.quietHours.end)}`;
  const towns = TOWNS.map((t) => config.towns[t]?.name || t).join(" and ");
  const depth = STAND_INS.blowerMaxDepthCm;
  const platinum = config.tiers.platinum;

  return [
    {
      id: "first",
      title: "Five things to know first",
      blocks: [
        {
          kind: "steps",
          items: [
            { lead: "Rules decide. You approve.", text: "Every number and every call comes from the rules in Settings. Crews see nothing until a person approves the plan." },
            { lead: `${name} never messages a customer.`, text: "It writes drafts. You copy one, check it, and send it yourself." },
            {
              lead: shadowN > 0 ? `The first ${count(shadowN, "event is", "events are")} shadow mode.` : "Shadow mode is switched off in Settings.",
              text:
                shadowN > 0
                  ? `${name} plans, you run the storm your own way and log what you did, and the app shows the differences. Nothing can be published to crews until those events are closed.`
                  : "Plans can be approved and published from the first event.",
            },
            { lead: "FILL IN values are stand-ins.", text: `Where a setting is blank, ${name} uses a cautious guess and tells you. Times and costs built on a guess are only as good as the guess.` },
            {
              lead: "The background check depends on the hosting schedule.",
              text: `${name} is set up to check about once an hour by itself. It also checks when you open the Today tab and the plan is stale, and whenever you tap Refresh.`,
            },
          ],
        },
      ],
    },
    {
      id: "settings",
      title: "Before the first storm: Settings",
      blocks: [
        {
          kind: "p",
          text: "Open the Settings tab. It is split into sections (service tiers, times, event rules, fleet, money and so on). Each section has its own Save button, so change one section, save it, then move on. If a value is not allowed, nothing in that section is saved and the page says what to fix. Each section also has a button to put it back to its starting values.",
        },
        { kind: "p", text: "Two badges show what still needs you:" },
        {
          kind: "points",
          items: [
            {
              lead: "FILL IN",
              text: `The field is blank and ${name} is using a stand-in. The stand-ins are ${STAND_INS.minPerDriveway} minutes per driveway, a blower depth limit of ${depth.dry} cm in dry snow, ${depth.average} cm in average snow and ${depth.wet} cm in wet snow, and a ${STAND_INS.maxShiftHours} hour shift.`,
            },
            {
              lead: "CONFIRM",
              text: platinum.confirmed
                ? "The value is a starting value nobody has confirmed. Check it, tick confirmed, and save."
                : `The value is a starting value nobody has confirmed. Platinum is at a ${platinum.triggerCm} cm trigger and is marked this way now. Check it, tick confirmed, and save.`,
            },
          ],
        },
        {
          kind: "p",
          text: "Fill in the fleet first (blower depth limits, longest shift, operator cost per hour and fuel cost per hour for each tractor), then the money section. Until then the plan lists what it had to assume, and the cost line says what is not counted.",
        },
      ],
    },
    {
      id: "routes",
      title: "Before the first storm: Routes",
      blocks: [
        {
          kind: "p",
          text: "Open the Routes tab. Routes are counts and times only: how many driveways of each tier, kilometres, and minutes. Never type an address or a customer name there.",
        },
        {
          kind: "points",
          items: [
            {
              lead: "By hand",
              text: "Use Add a route and fill in the name, the unit, the town, the route set, the stops per tier, the kilometres, and either the minutes per driveway or the total minutes for the whole route. If you type a total, the total wins.",
            },
            {
              lead: "By CSV",
              text: "Download the CSV, edit it in a spreadsheet, and import it. Tick Replace all routes with this file to replace everything. Left unticked, the routes in the file are added to the ones already there. If any row has a mistake, nothing is imported and each mistake is listed with its line number.",
            },
          ],
        },
        { kind: "code", label: "The CSV columns", text: ROUTES_CSV_HEADER },
        { kind: "code", label: "A made-up example row", text: ROUTES_CSV_EXAMPLE_ROW },
        {
          kind: "p",
          text: "Route set is Platinum only, Gold + Platinum or Silver + Bronze. Breakdown is yes for a route in the breakdown set and no for a normal route.",
        },
      ],
    },
    {
      id: "event",
      title: "Running an event, start to finish",
      blocks: [
        {
          kind: "steps",
          items: [
            {
              lead: "Watch.",
              text: `The Today tab shows each town as GO, STANDBY or STAND DOWN, with the reason. When the forecast for a town reaches a service trigger, on the likely number or the high estimate, ${name} opens a snow event by itself. You do not create one.`,
            },
            {
              lead: "GO.",
              text: `Read the passes. Each one shows Report (operators at the yard), Roll (wheels moving) and Finish. A pass that will finish after the ${deadline} deadline is marked late.`,
            },
            {
              lead: "Measure.",
              text: "Go out with a ruler, type the depth under Measured at the yard, and save it. Measured always beats forecast: the plan is worked out again from your number.",
            },
            {
              lead: "Breakdown.",
              text: "If a tractor goes down, tap its button under Breakdown switch. The plan moves to the breakdown routes. Tap it again when the tractor is back.",
            },
            { lead: "Mark passes done.", text: "Tap Mark done on a pass when it is finished, so the plan does not schedule it again." },
            {
              lead: "Approve.",
              text: `Under Approve and publish, approve the plan. Crews see it from that moment. ${name} refuses when the event is in shadow mode, when a newer plan exists than the one you were looking at, or when the plan has no passes. If the plan changes after you approve, the page says so and you approve again: that makes a new version.`,
            },
            {
              lead: "Copy and print.",
              text: "Copy for the group chat gives the dispatch as plain text. Print sheet gives a two page sheet: page 1 is status, weather, pass plan and times, page 2 is crew assignments, salting list, safety notes and risks. The money section is not printed. A sheet that was never approved is marked DRAFT.",
            },
            {
              lead: "Crews read it.",
              text: "The crew app shows the Snow Event Dispatch on the home screen. Each person taps I read it. The Today tab shows how many have, out of the whole crew, and lists their names. A new version asks everyone to read it again.",
            },
            {
              lead: "Customer messages.",
              text: `Under Customer message drafts, copy the message for a town and package, check it, and send it your usual way. During quiet hours (${quiet}) the draft says not to send before quiet hours end.`,
            },
            {
              lead: "Log what was done.",
              text: "After the storm, open the Events tab, open the event, and fill in What was actually done: measured snow, when the last Gold or Platinum driveway was cleared, each pass, real minutes per route, missed stops, complaints, damage, salt, and on-call and salt revenue. Leave a field blank if you do not know it. You can save and come back.",
            },
            {
              lead: "Close.",
              text: "Tap Close event and show the review. This cannot be undone. The event leaves the crew app, the log is locked, and the review appears: forecast against measured, whether Gold and Platinum made the deadline, and the list of differences between the plan and what you did.",
            },
            {
              lead: "Scorecard.",
              text: `The Scorecard tab adds up the closed events: how often Gold and Platinum were clear by ${deadline}, how far off the forecast was, and the cost and revenue per event.`,
            },
          ],
        },
      ],
    },
    {
      id: "learns",
      title: `What ${name} learns`,
      blocks: [
        {
          kind: "p",
          text: `When you close an event, ${name} looks at the real route minutes you logged. Once a route has real times from at least two closed events, it works out minutes per driveway from the middle value of the last five and saves it on the route. The event page lists every route it changed, from what to what. A route with a total typed in keeps using the total.`,
        },
        { kind: "p", text: "The cost on the review is the planned cost from the last plan before the event was closed. It is not payroll." },
      ],
    },
    {
      id: "shadow",
      title: "Shadow mode",
      blocks: [
        {
          kind: "p",
          text:
            shadowN > 0
              ? `For the first ${count(shadowN, "event", "events")} (you can change the number in Settings), ${name} only plans and compares. The approve button is replaced by an explanation, the print sheet is marked DRAFT, and crews see nothing. Run the storm your way, log it, close it, and read the differences. After those events are closed, new events can be approved and published.`
              : `Shadow mode is set to 0 events in Settings, so it is off. When it is on, ${name} only plans and compares for the first events: nothing can be approved or published until they are closed.`,
        },
      ],
    },
    {
      id: "weather",
      title: "Where the weather comes from, and how often",
      blocks: [
        {
          kind: "points",
          items: [
            {
              lead: "Forecast models, through Open-Meteo.",
              text: "The Environment Canada model as the main source, the European model (ECMWF) as the second opinion, and the US model (GFS) as the back-up.",
            },
            { lead: "Environment Canada forecast and warnings", text: `for ${towns}.` },
            { lead: "Environment Canada alerts", text: "for the area around both towns." },
            { lead: "A weather station reading", text: "from the Environment Canada station between the two towns, with Petawawa airport as the back-up." },
          ],
        },
        {
          kind: "p",
          text: `How often: ${every(rules.pull.normalMin)}, and ${every(rules.pull.nearEventMin)} once an event is within ${count(rules.pull.nearEventHours, "hour", "hours")}. You can change these in Settings. The Refresh button pulls everything now, but no feed is asked twice within about ${count(RUN_FIXED.minPullGapMin, "minute", "minutes")}. The Today tab shows when each feed last answered. If a feed is down, ${name} plans from what it last got and says so.`,
        },
        {
          kind: "p",
          text: `The hourly check runs on the hosting schedule. If the schedule is not running, nothing is lost: ${name} checks again when someone opens the Today tab or taps Refresh. It just will not alert you by itself.`,
        },
        {
          kind: "p",
          text: `When the plan changes in a way that matters, and a town is on GO or STANDBY or just was, ${name} puts a line in the admin notifications and sends the owner alert (email and text, where those are set up).`,
        },
      ],
    },
    {
      id: "ai",
      title: "What the AI does and does not do",
      subtitle: aiOn ? "The AI is on right now" : "The AI is off right now: no API key is set on the server",
      blocks: [
        { kind: "p", text: "The AI is optional. It is on only when an API key is set on the server." },
        {
          kind: "points",
          items: [
            { lead: "It rewrites words:", text: "the plain-language explanation of the plan and the customer message drafts." },
            { lead: "It never decides anything.", text: "Status, passes, times and the salt call all come from the rules before the AI is asked." },
            { lead: "It is sent a numbers-only fact sheet:", text: "no customer names, no addresses, no salt list." },
            {
              lead: "Its text is checked against the plan.",
              text: "If it contains a number that is not in the plan, the text is thrown away and the rule-written words are shown instead.",
            },
            { lead: "If the AI is off, slow or down,", text: `${name} works the same with the rule-written words.` },
          ],
        },
      ],
    },
    {
      id: "limits",
      title: "Limits to keep in mind",
      blocks: [
        {
          kind: "points",
          items: [
            { text: `${name} does not write to Jobber or QuickBooks, and it does not send email or texts to customers.` },
            { text: "The salting list comes from winter reservations with the salt add-on. It shows street addresses only, in the admin and on the crew sheet." },
            { text: "The forecast can be wrong. That is why measured snow always wins, and why the first events are shadow mode." },
            { text: "A long salting list can push the printed sheet onto a third page." },
          ],
        },
      ],
    },
  ];
}

function ItemText({ item }: { item: Item }) {
  return (
    <>
      {item.lead && <strong className="font-semibold text-white">{item.lead} </strong>}
      {item.text}
    </>
  );
}

function BlockView({ block }: { block: Block }) {
  if (block.kind === "p") return <p className="text-[14px] leading-relaxed text-slate-300">{block.text}</p>;
  if (block.kind === "code") {
    return (
      <div>
        <p className="text-[12px] font-medium text-slate-400">{block.label}</p>
        <pre className="mt-1 overflow-x-auto rounded-lg border border-white/[0.07] bg-black/30 p-3 text-[12px] leading-snug text-slate-200">
          <code>{block.text}</code>
        </pre>
      </div>
    );
  }
  if (block.kind === "steps") {
    return (
      <ol className="list-decimal space-y-2.5 pl-5 text-[14px] leading-relaxed text-slate-300 marker:font-semibold marker:text-slate-500">
        {block.items.map((item) => (
          <li key={`${item.lead ?? ""}${item.text}`} className="pl-1">
            <ItemText item={item} />
          </li>
        ))}
      </ol>
    );
  }
  return (
    <ul className="list-disc space-y-2 pl-5 text-[14px] leading-relaxed text-slate-300 marker:text-slate-600">
      {block.items.map((item) => (
        <li key={`${item.lead ?? ""}${item.text}`} className="pl-1">
          <ItemText item={item} />
        </li>
      ))}
    </ul>
  );
}

export default async function HowItWorksPage() {
  await requireRole([...SCOUT_ROLES]);
  const config = await getConfig();
  const aiOn = Boolean(process.env.ANTHROPIC_API_KEY);
  const sections = guide(config, aiOn);
  const towns = TOWNS.map((t) => config.towns[t]?.name || t).join(" and ");

  return (
    <div className="space-y-5">
      <PageHeader
        title="How it works"
        description={`${SCOUT_NAME} watches the weather for ${towns} and says GO, STANDBY or STAND DOWN for each town: how many passes, when to report and roll, who drives what, and whether to salt.`}
      />

      <nav aria-label="On this page" className="flex flex-wrap gap-x-4 gap-y-1">
        {sections.map((s) => (
          <a key={s.id} href={`#${s.id}`} className="inline-flex min-h-11 items-center text-[13px] text-sky-300 hover:text-white">
            {s.title}
          </a>
        ))}
      </nav>

      {sections.map((s) => (
        <div key={s.id} id={s.id} className="scroll-mt-20">
          <Panel title={s.title} subtitle={s.subtitle}>
            <div className="max-w-3xl space-y-3">
              {s.blocks.map((b, i) => (
                <BlockView key={`${s.id}:${i}`} block={b} />
              ))}
            </div>
          </Panel>
        </div>
      ))}
    </div>
  );
}
