import Link from "next/link";
import { ChevronLeft, ChevronRight, Plus, Send } from "lucide-react";
import { getDb } from "@/lib/db";
import { NotConfigured } from "@/components/admin/not-configured";
import { AutoRefresh } from "@/components/admin/game-plan/auto-refresh";
import { Badge, PageHeader, Panel, adminBtn, td, th } from "@/components/admin/page-header";
import { ActionForm, SubmitButton } from "@/components/admin/crm/action-form";
import { ScheduleBoard, type BoardVisit } from "@/components/admin/crm/schedule-board";
import { chip, chipOn, input } from "@/components/admin/crm/styles";
import { TileMap, type MapPin } from "@/components/admin/crm/tile-map";
import { clientName } from "@/lib/crm/client-shared";
import { money, oneLineAddress } from "@/lib/crm/format";
import { torontoDay } from "@/lib/crm/quote-shared";
import { assigneeNames, whoLabel } from "@/lib/crm/people-shared";
import {
  DIVISIONS, DIVISION_HEX, DIVISION_LABEL, VISIT_BADGE, VISIT_CLOSED, VISIT_STATUS_LABEL,
  addDays, addMonths, cleanYard, dayLong, dayShort, divisionHex, isYmd, monthGrid, monthLabel, weekStart, windowLabel,
} from "@/lib/crm/schedule-shared";
import { getSetting } from "@/lib/crm/settings";
import { pushDayAction } from "../job-actions";
import { sendToDispatchAction } from "../dispatch-actions";
import { dispatchGate, refreshDispatchStatusFor } from "@/lib/crm/dispatch-tasks";
import { appPeopleLabel } from "@/lib/crm/dispatch-tasks-shared";
import { DISPATCH_APP_ORIGIN } from "@/lib/dispatch-embed";
import { requireCrm } from "@/lib/crm/access";

export const dynamic = "force-dynamic";
export const metadata = { title: "Schedule" };

const VIEWS = [
  { key: "week", label: "Week" },
  { key: "day", label: "Day" },
  { key: "month", label: "Month" },
  { key: "list", label: "List" },
  { key: "map", label: "Map" },
] as const;
type View = (typeof VIEWS)[number]["key"];

export default async function SchedulePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireCrm();
  const db = getDb();
  if (!db) return <NotConfigured service="Database" reason="The CRM needs the database." envVars={["DATABASE_URL"]} />;
  const sp = await searchParams;
  const today = torontoDay();
  const view: View = VIEWS.some((v) => v.key === sp.view) ? (sp.view as View) : "week";
  const anchor = isYmd(sp.d) ? sp.d : today;
  const crewFilter = typeof sp.crew === "string" ? sp.crew.slice(0, 40) : "";
  const div = DIVISIONS.includes(sp.div as (typeof DIVISIONS)[number]) ? (sp.div as string) : "";

  const days =
    view === "month" ? monthGrid(anchor)
    : view === "week" ? Array.from({ length: 7 }, (_, i) => addDays(weekStart(anchor), i))
    : view === "list" ? Array.from({ length: 14 }, (_, i) => addDays(anchor, i))
    : [anchor];
  const step = (dir: 1 | -1) => (view === "month" ? addMonths(anchor, dir) : addDays(anchor, dir * (view === "week" ? 7 : view === "list" ? 14 : 1)));
  const title = view === "month" ? monthLabel(anchor) : view === "week" || view === "list" ? `${dayShort(days[0])} to ${dayShort(days[days.length - 1])}` : dayLong(anchor);

  const crewWhere = crewFilter === "none" ? { crewId: null } : crewFilter ? { crewId: crewFilter } : {};
  const divWhere = div ? { job: { division: div } } : {};
  const select = {
    id: true, date: true, crewId: true, sortOrder: true, status: true, title: true, windowStart: true, windowEnd: true, subtotalCents: true, crewNote: true,
    job: { select: { number: true, division: true } },
    customer: { select: { firstName: true, lastName: true, companyName: true, kind: true } },
    property: { select: { streetAddress: true, street2: true, city: true, lat: true, lng: true } },
    stop: { select: { id: true } },
    clientReply: true,
    assignees: true,
    dispatchState: true,
    dispatchDoneAt: true,
    dispatchPeople: true,
  } as const;

  // Who the app gave each visit to, and what the crews ticked done, first. Quick, and silent when Dispatch is off or slow.
  if (view !== "month") {
    await refreshDispatchStatusFor(db, (await db.crmVisit.findMany({ where: { date: { gte: days[0], lte: days[days.length - 1] }, dispatchState: { in: ["sent", "error"] } }, select: { id: true }, take: 200 })).map((v) => v.id));
  }
  const gate = await dispatchGate(db);

  const [crews, rows, loose, yardRaw] = await Promise.all([
    db.crew.findMany({ where: { active: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.crmVisit.findMany({
      where: { date: { gte: days[0], lte: days[days.length - 1] }, status: { notIn: ["cancelled", "skipped"] }, ...crewWhere, ...divWhere },
      orderBy: [{ date: "asc" }, { crewId: "asc" }, { sortOrder: "asc" }, { createdAt: "asc" }],
      take: 1500,
      select,
    }),
    db.crmVisit.findMany({
      where: { job: { status: "active", ...(div ? { division: div } : {}) }, OR: [{ date: null, status: "scheduled" }, { status: "skipped" }], ...(crewFilter && crewFilter !== "none" ? { OR: undefined, AND: [{ OR: [{ date: null, status: "scheduled" }, { status: "skipped" }] }, { OR: [{ crewId: crewFilter }, { crewId: null }] }] } : {}) },
      orderBy: { createdAt: "asc" },
      take: 200,
      select,
    }),
    getSetting<unknown>(db, "routes.yard", null),
  ]);
  const toBoard = (v: (typeof rows)[number]): BoardVisit => ({
    id: v.id, date: v.date, crewId: v.crewId, status: v.status, title: v.title, division: v.job.division,
    client: clientName(v.customer), address: v.property ? oneLineAddress(v.property) : "", window: windowLabel(v.windowStart, v.windowEnd),
    jobNumber: v.job.number, onApp: !!v.stop, movable: !VISIT_CLOSED.includes(v.status) && v.status !== "in_progress", note: v.status === "skipped" ? v.crewNote : null,
    reply: v.status === "scheduled" ? v.clientReply : null,
    people: assigneeNames(v.assignees),
    inApp: appPeopleLabel(v),
  });
  const visits = rows.map(toBoard);
  const unscheduled = loose.map(toBoard);
  const crewName = (id: string | null) => (id ? (crews.find((c) => c.id === id)?.name ?? "Crew") : "No crew");
  /** The crew, the people picked one by one, or both. "No crew" only when the visit has neither. */
  const who = (v: (typeof rows)[number]) => whoLabel(v.crewId ? crewName(v.crewId) : null, v.assignees);
  const booked = rows.reduce((a, v) => a + v.subtotalCents, 0);
  const doneCount = rows.filter((v) => v.status === "completed").length;
  const query = `${crewFilter ? `&crew=${crewFilter}` : ""}${div ? `&div=${div}` : ""}`;
  const href = (o: { view?: string; d?: string; crew?: string; div?: string }) => {
    const q = new URLSearchParams();
    q.set("view", o.view ?? view);
    q.set("d", o.d ?? anchor);
    const c = o.crew ?? crewFilter;
    const dv = o.div ?? div;
    if (c) q.set("crew", c);
    if (dv) q.set("div", dv);
    return `/admin/crm/schedule?${q.toString()}`;
  };
  const todays = view === "day" || view === "map" ? rows : [];
  const noCrew = todays.filter((v) => !v.crewId).length;
  const notSent = todays.filter((v) => v.crewId && !v.stop).length;
  const doneInDispatch = todays.filter((v) => v.dispatchDoneAt && v.status !== "completed").length;

  // Map view: number each crew's stops in route order.
  const pins: MapPin[] = [];
  if (view === "map") {
    const seq = new Map<string, number>();
    for (const v of rows) {
      const n = (seq.get(v.crewId ?? "") ?? 0) + 1;
      seq.set(v.crewId ?? "", n);
      if (v.property?.lat != null && v.property?.lng != null) {
        pins.push({ lat: v.property.lat, lng: v.property.lng, label: String(n), color: divisionHex(v.job.division), title: `${n}. ${clientName(v.customer)} · ${v.title} · ${who(v)}`, href: `/admin/crm/visits/${v.id}`, dim: v.status === "completed" });
      }
    }
  }

  return (
    <div className="space-y-4">
      <AutoRefresh seconds={30} />
      <p role="note" className="rounded-lg border border-sky-400/30 bg-sky-400/10 p-3 text-[13px] text-sky-100">
        The schedule now lives in the PVS Dispatch app, under Schedule and To-do: jobs booked here go there, people are put on them there, and everyone tracks them there.{" "}
        <a href={DISPATCH_APP_ORIGIN} target="_blank" rel="noopener noreferrer" className="font-medium underline underline-offset-2">Open PVS Dispatch</a>. This page stays for old links.
      </p>
      <PageHeader
        title="Schedule"
        description={`${title} · ${rows.length} visit${rows.length === 1 ? "" : "s"}${rows.length ? `, ${doneCount} done · ${money(booked)} booked before tax` : ""}`}
        actions={
          <>
            <Link href={`/admin/crm/routes?d=${anchor}`} className={adminBtn.secondary}>Routes</Link>
            <Link href="/admin/crm/jobs/new" className={adminBtn.primary}><Plus className="h-4 w-4" /> New job</Link>
          </>
        }
      />

      <div className="flex flex-wrap items-center gap-2">
        <nav aria-label="View" className="flex gap-1.5 overflow-x-auto">
          {VIEWS.map((v) => <Link key={v.key} href={href({ view: v.key })} className={view === v.key ? chipOn : chip}>{v.label}</Link>)}
        </nav>
        <div className="ml-auto flex items-center gap-1.5">
          <Link href={href({ d: step(-1) })} aria-label="Earlier" className={`${adminBtn.secondary} w-9 justify-center px-0`}><ChevronLeft className="h-4 w-4" /></Link>
          <Link href={href({ d: today })} className={adminBtn.secondary}>Today</Link>
          <Link href={href({ d: step(1) })} aria-label="Later" className={`${adminBtn.secondary} w-9 justify-center px-0`}><ChevronRight className="h-4 w-4" /></Link>
          <form method="get" className="hidden items-center gap-1.5 sm:flex">
            <input type="hidden" name="view" value={view} />
            {crewFilter && <input type="hidden" name="crew" value={crewFilter} />}
            {div && <input type="hidden" name="div" value={div} />}
            <input type="date" name="d" defaultValue={anchor} aria-label="Go to date" className={`${input} h-9 w-[150px]`} />
            <button type="submit" className={adminBtn.secondary}>Go</button>
          </form>
        </div>
      </div>

      <div className="space-y-1.5">
        <nav aria-label="Filter by crew" className="flex gap-1.5 overflow-x-auto pb-0.5">
          <Link href={href({ crew: "" }).replace(/&crew=[^&]*/, "")} className={!crewFilter ? chipOn : chip}>All crews</Link>
          {crews.map((c) => <Link key={c.id} href={href({ crew: c.id })} className={crewFilter === c.id ? chipOn : chip}>{c.name}</Link>)}
          <Link href={href({ crew: "none" })} className={crewFilter === "none" ? chipOn : chip}>No crew</Link>
        </nav>
        <nav aria-label="Filter by division" className="flex gap-1.5 overflow-x-auto pb-0.5">
          <Link href={href({ div: "" }).replace(/&div=[^&]*/, "")} className={!div ? chipOn : chip}>All divisions</Link>
          {DIVISIONS.map((d) => (
            <Link key={d} href={href({ div: d })} className={div === d ? chipOn : chip}>
              <span className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: DIVISION_HEX[d] }} /> {DIVISION_LABEL[d]}
            </Link>
          ))}
        </nav>
      </div>

      {(view === "day" || view === "map") && rows.length > 0 && (
        <div className="flex flex-wrap items-center gap-3 rounded-lg border border-white/[0.07] bg-[#0E1322] p-3">
          <div className="min-w-0 flex-1 text-[13px] text-slate-300">
            {doneInDispatch > 0 && <span className="block text-emerald-300">{doneInDispatch} ticked done in PVS Dispatch. Open each to check it and mark it complete.</span>}
            {notSent > 0 ? <span>{notSent} visit{notSent === 1 ? " is" : "s are"} not on the crew app yet.</span> : <span className="text-emerald-300">Every visit with a crew is on the crew app.</span>}
            {noCrew > 0 && <span className="text-amber-200"> {noCrew} {noCrew === 1 ? "has" : "have"} no crew.</span>}
          </div>
          {gate.configured && gate.switchOn && !gate.jobsOnCrm && (
            <ActionForm action={sendToDispatchAction} confirm={`Send ${dayLong(anchor)} to PVS Dispatch? Each visit goes on the app's Schedule and To-do with nobody on it yet: people are put on it in the app.`}>
              <input type="hidden" name="date" value={anchor} />
              <SubmitButton className={adminBtn.secondary}>Send to Dispatch</SubmitButton>
            </ActionForm>
          )}
          <ActionForm action={pushDayAction} confirm={`Send ${dayLong(anchor)} to the crew app? Crews will see these stops on their phones.${gate.configured && gate.switchOn ? " Visits that are also on PVS Dispatch will show twice for the crew." : ""}`}>
            <input type="hidden" name="date" value={anchor} />
            {crewFilter && crewFilter !== "none" && <input type="hidden" name="crewId" value={crewFilter} />}
            <SubmitButton className={adminBtn.primary}><Send className="h-4 w-4" /> Send to crew app</SubmitButton>
          </ActionForm>
        </div>
      )}

      {(view === "week" || view === "month" || view === "day") && (
        <ScheduleBoard view={view} anchor={anchor} days={days} today={today} visits={visits} unscheduled={unscheduled} crews={crews} query={query} />
      )}

      {view === "list" && (
        <div className="space-y-4">
          {unscheduled.length > 0 && (
            <p className="rounded-lg border border-amber-400/25 bg-amber-400/[0.06] p-3 text-[13px] text-amber-100">
              {unscheduled.length} visit{unscheduled.length === 1 ? "" : "s"} waiting for a day. Open the <Link href={href({ view: "week" })} className="underline">week view</Link> to book them.
            </p>
          )}
          {rows.length === 0 && <Panel><p className="py-4 text-center text-[13.5px] text-slate-400">Nothing booked in these two weeks.</p></Panel>}
          {days.filter((d) => rows.some((v) => v.date === d)).map((d) => {
            const list = rows.filter((v) => v.date === d);
            return (
              <Panel key={d} title={<Link href={href({ view: "day", d })} className="hover:underline">{dayLong(d)}</Link>} subtitle={`${list.length} visit${list.length === 1 ? "" : "s"} · ${money(list.reduce((a, v) => a + v.subtotalCents, 0))}`} bodyClassName="p-0">
                <ul className="divide-y divide-white/[0.05] md:hidden">
                  {list.map((v) => (
                    <li key={v.id}>
                      <Link href={`/admin/crm/visits/${v.id}`} className="block border-l-[3px] px-3 py-2.5" style={{ borderLeftColor: divisionHex(v.job.division) }}>
                        <span className="flex items-center justify-between gap-2"><span className="text-[14px] font-semibold text-white">{clientName(v.customer)}</span><Badge cls={VISIT_BADGE[v.status]}>{VISIT_STATUS_LABEL[v.status]}</Badge></span>
                        <span className="block text-[12.5px] text-slate-300">{v.title}</span>
                        <span className="block text-[12px] text-slate-500">{[windowLabel(v.windowStart, v.windowEnd), who(v), v.property ? oneLineAddress(v.property) : ""].filter(Boolean).join(" · ")}</span>
                        {appPeopleLabel(v) && <span className={`block text-[12px] ${appPeopleLabel(v)!.needs ? "text-amber-200" : "text-slate-400"}`}>{appPeopleLabel(v)!.text}</span>}
                      </Link>
                    </li>
                  ))}
                </ul>
                <div className="hidden overflow-x-auto md:block">
                  <table className="w-full text-left">
                    <thead><tr><th className={th}>Window</th><th className={th}>Client</th><th className={th}>Visit</th><th className={th}>Address</th><th className={th}>Crew or people</th><th className={th}>Status</th><th className={`${th} text-right`}>Before tax</th></tr></thead>
                    <tbody>
                      {list.map((v) => (
                        <tr key={v.id} className="border-t border-white/[0.05] hover:bg-white/[0.02]">
                          <td className={`${td} whitespace-nowrap text-slate-400`}><span className="mr-2 inline-block h-2.5 w-2.5 rounded-sm align-middle" style={{ backgroundColor: divisionHex(v.job.division) }} />{windowLabel(v.windowStart, v.windowEnd) || "Any time"}</td>
                          <td className={td}><Link href={`/admin/crm/visits/${v.id}`} className="font-medium text-white hover:underline">{clientName(v.customer)}</Link></td>
                          <td className={td}>{v.title}</td>
                          <td className={`${td} text-slate-400`}>{v.property ? oneLineAddress(v.property) : "No address"}</td>
                          <td className={td}>
                            {v.crewId || assigneeNames(v.assignees) ? who(v) : <span className="text-amber-200">No crew</span>}
                            {appPeopleLabel(v) && <span className={`block text-[12px] ${appPeopleLabel(v)!.needs ? "text-amber-200" : "text-slate-400"}`}>{appPeopleLabel(v)!.text}</span>}
                          </td>
                          <td className={td}><Badge cls={VISIT_BADGE[v.status]}>{VISIT_STATUS_LABEL[v.status]}</Badge></td>
                          <td className={`${td} text-right tabular-nums`}>{money(v.subtotalCents)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Panel>
            );
          })}
        </div>
      )}

      {view === "map" && (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_300px]">
          <div>
            <TileMap pins={pins} yard={cleanYard(yardRaw)} />
            {rows.some((v) => v.property?.lat == null) && (
              <p className="mt-1 text-[12px] text-amber-200">{rows.filter((v) => v.property?.lat == null).length} stop(s) have no map pin and are not shown. Set the pin on the client&apos;s property.</p>
            )}
          </div>
          <Panel title={dayLong(anchor)} subtitle="Numbers follow each crew's route order" bodyClassName="p-0">
            {rows.length === 0 ? (
              <p className="p-4 text-[13px] text-slate-400">Nothing booked this day.</p>
            ) : (
              <ul className="divide-y divide-white/[0.05]">
                {rows.map((v) => (
                  <li key={v.id}>
                    <Link href={`/admin/crm/visits/${v.id}`} className="block border-l-[3px] px-3 py-2 hover:bg-white/[0.02]" style={{ borderLeftColor: divisionHex(v.job.division) }}>
                      <span className="block text-[13.5px] font-medium text-white">{clientName(v.customer)}</span>
                      <span className="block truncate text-[12px] text-slate-500">{[who(v), v.property ? oneLineAddress(v.property) : "No address"].join(" · ")}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>
      )}
    </div>
  );
}
