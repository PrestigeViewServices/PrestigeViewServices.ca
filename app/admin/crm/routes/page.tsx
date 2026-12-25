import Link from "next/link";
import { ChevronLeft, ChevronRight, Send, Sparkles } from "lucide-react";
import { getDb } from "@/lib/db";
import { NotConfigured } from "@/components/admin/not-configured";
import { AutoRefresh } from "@/components/admin/game-plan/auto-refresh";
import { PageHeader, Panel, adminBtn } from "@/components/admin/page-header";
import { ActionForm, SubmitButton } from "@/components/admin/crm/action-form";
import { RouteList, type RouteStop } from "@/components/admin/crm/route-list";
import { chip, chipOn, hint, input } from "@/components/admin/crm/styles";
import { TileMap } from "@/components/admin/crm/tile-map";
import { getCrmActor, requireCrm } from "@/lib/crm/access";
import { clientName } from "@/lib/crm/client-shared";
import { money, oneLineAddress } from "@/lib/crm/format";
import { torontoDay } from "@/lib/crm/quote-shared";
import { AVG_KMH, addDays, cleanYard, dayLong, divisionHex, hoursLabel, isYmd, routeStats, windowLabel, type Pt } from "@/lib/crm/schedule-shared";
import { getSetting } from "@/lib/crm/settings";
import { optimizeRouteAction, pushDayAction } from "../job-actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Routes" };

export default async function RoutesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireCrm();
  const db = getDb();
  if (!db) return <NotConfigured service="Database" reason="The CRM needs the database." envVars={["DATABASE_URL"]} />;
  const sp = await searchParams;
  const today = torontoDay();
  const date = isYmd(sp.d) ? sp.d : today;
  const only = typeof sp.crew === "string" ? sp.crew.slice(0, 40) : "";

  const [crews, visits, yardRaw, actor, noCrew] = await Promise.all([
    db.crew.findMany({ where: { active: true }, orderBy: { name: "asc" }, select: { id: true, name: true, truck: true, _count: { select: { members: { where: { active: true } } } } } }),
    db.crmVisit.findMany({
      where: { date, crewId: only ? only : { not: null }, status: { notIn: ["cancelled", "skipped"] } },
      orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
      select: {
        id: true, crewId: true, status: true, title: true, windowStart: true, windowEnd: true, durationMin: true, subtotalCents: true,
        job: { select: { division: true } },
        customer: { select: { firstName: true, lastName: true, companyName: true, kind: true } },
        property: { select: { streetAddress: true, street2: true, city: true, lat: true, lng: true } },
        stop: { select: { id: true } },
      },
    }),
    getSetting<unknown>(db, "routes.yard", null),
    getCrmActor(),
    db.crmVisit.count({ where: { date, crewId: null, status: { notIn: ["cancelled", "skipped"] } } }),
  ]);
  const yard = cleanYard(yardRaw);
  const working = crews.filter((c) => visits.some((v) => v.crewId === c.id));
  const href = (d: string, c = only) => `/admin/crm/routes?d=${d}${c ? `&crew=${c}` : ""}`;

  const routes = working.map((c) => {
    const list = visits.filter((v) => v.crewId === c.id);
    const pts: (Pt | null)[] = list.map((v) => (v.property?.lat != null && v.property?.lng != null ? { lat: v.property.lat, lng: v.property.lng } : null));
    const stats = routeStats(pts, yard);
    const onSite = list.reduce((a, v) => a + (v.durationMin ?? 0), 0);
    const revenue = list.reduce((a, v) => a + v.subtotalCents, 0);
    const people = Math.max(1, c._count.members);
    const dayMinutes = stats.driveMinutes + onSite;
    const stops: RouteStop[] = list.map((v, i) => ({
      id: v.id, client: clientName(v.customer), title: v.title, address: v.property ? oneLineAddress(v.property) : "", window: windowLabel(v.windowStart, v.windowEnd), status: v.status,
      color: divisionHex(v.job.division), hasPin: !!pts[i], legKm: stats.legs[i]?.km ?? null, legMin: stats.legs[i]?.minutes ?? null, durationMin: v.durationMin, onApp: !!v.stop,
    }));
    return { crew: c, list, pts, stats, onSite, revenue, people, dayMinutes, stops, sent: list.filter((v) => v.stop).length };
  });

  return (
    <div className="space-y-4">
      <AutoRefresh seconds={45} />
      <PageHeader
        title="Routes"
        description={`${dayLong(date)} · stop order, distance and drive time for each crew, so you can see how tight the route is.`}
        actions={<Link href={`/admin/crm/schedule?view=day&d=${date}`} className={adminBtn.secondary}>Day on the schedule</Link>}
      />

      <div className="flex flex-wrap items-center gap-2">
        <Link href={href(addDays(date, -1))} aria-label="Day before" className={`${adminBtn.secondary} w-9 justify-center px-0`}><ChevronLeft className="h-4 w-4" /></Link>
        <Link href={href(today)} className={adminBtn.secondary}>Today</Link>
        <Link href={href(addDays(date, 1))} aria-label="Day after" className={`${adminBtn.secondary} w-9 justify-center px-0`}><ChevronRight className="h-4 w-4" /></Link>
        <form method="get" className="flex items-center gap-1.5">
          {only && <input type="hidden" name="crew" value={only} />}
          <input type="date" name="d" defaultValue={date} aria-label="Go to date" className={`${input} h-9 w-[150px]`} />
          <button type="submit" className={adminBtn.secondary}>Go</button>
        </form>
      </div>
      <nav aria-label="Filter by crew" className="flex gap-1.5 overflow-x-auto pb-0.5">
        <Link href={href(date, "")} className={!only ? chipOn : chip}>All crews</Link>
        {crews.map((c) => <Link key={c.id} href={href(date, c.id)} className={only === c.id ? chipOn : chip}>{c.name}</Link>)}
      </nav>

      {noCrew > 0 && (
        <p className="rounded-lg border border-amber-400/25 bg-amber-400/[0.06] p-3 text-[13px] text-amber-100">
          {noCrew} visit{noCrew === 1 ? " has" : "s have"} no crew this day, so {noCrew === 1 ? "it is" : "they are"} on nobody&apos;s route. <Link href={`/admin/crm/schedule?view=day&d=${date}`} className="underline">Assign on the schedule</Link>.
        </p>
      )}
      {!yard && routes.length > 0 && (
        <p className="text-[12.5px] text-slate-500">
          No yard address is set, so distances start at the first stop and end at the last.{" "}
          {actor?.kind === "owner" ? <Link href="/admin/crm/settings" className="text-primary hover:underline">Set the yard in CRM Settings</Link> : "The owner can set the yard in CRM Settings."}
        </p>
      )}

      {routes.length === 0 && (
        <Panel><p className="py-6 text-center text-[13.5px] text-slate-400">No visits with a crew on {dayLong(date)}.</p></Panel>
      )}

      {routes.map((r) => {
        const perHour = r.dayMinutes > 0 ? Math.round(r.revenue / ((r.dayMinutes * r.people) / 60)) : null;
        const kmPerStop = r.list.length > 0 && r.stats.located > 1 ? r.stats.km / r.list.length : null;
        const drivePct = r.dayMinutes > 0 ? Math.round((r.stats.driveMinutes / r.dayMinutes) * 100) : null;
        const tiles = [
          { label: "Stops", value: String(r.list.length), sub: r.sent === r.list.length ? "All on the crew app" : `${r.sent} on the crew app` },
          { label: "Driving", value: r.stats.located > 1 || (yard && r.stats.located > 0) ? `${r.stats.km.toFixed(1)} km` : "n/a", sub: r.stats.driveMinutes ? `about ${hoursLabel(r.stats.driveMinutes)} at ${AVG_KMH} km/h` : "Needs map pins" },
          { label: "Route density", value: kmPerStop != null ? `${kmPerStop.toFixed(1)} km / stop` : "n/a", sub: drivePct != null && r.onSite > 0 ? `${drivePct}% of the day is driving` : "Add minutes on site to jobs", warn: drivePct != null && r.onSite > 0 && drivePct > 35 },
          { label: "Booked", value: money(r.revenue), sub: perHour != null && r.onSite > 0 ? `${money(perHour)} per crew hour (${r.people} ${r.people === 1 ? "person" : "people"})` : "Before tax" },
        ];
        return (
          <Panel
            key={r.crew.id}
            title={r.crew.name}
            subtitle={r.crew.truck ?? undefined}
          >
            <div className="mb-3 flex flex-wrap items-start gap-2">
              <ActionForm action={optimizeRouteAction}>
                <input type="hidden" name="date" value={date} /><input type="hidden" name="crewId" value={r.crew.id} />
                <SubmitButton className={adminBtn.secondary}><Sparkles className="h-4 w-4" /> Best order</SubmitButton>
              </ActionForm>
              <ActionForm action={pushDayAction} confirm={`Send ${r.crew.name}'s route for ${dayLong(date)} to the crew app?`}>
                <input type="hidden" name="date" value={date} /><input type="hidden" name="crewId" value={r.crew.id} />
                <SubmitButton className={adminBtn.primary}><Send className="h-4 w-4" /> {r.sent ? "Send again" : "Send to crew app"}</SubmitButton>
              </ActionForm>
            </div>
            <dl className="grid grid-cols-2 gap-2 lg:grid-cols-4">
              {tiles.map((t) => (
                <div key={t.label} className={`rounded-lg border p-2.5 ${t.warn ? "border-amber-400/30 bg-amber-400/[0.06]" : "border-white/[0.07] bg-white/[0.015]"}`}>
                  <dt className="text-[11.5px] text-slate-500">{t.label}</dt>
                  <dd className="text-[17px] font-semibold tabular-nums text-white">{t.value}</dd>
                  <dd className={`text-[11.5px] ${t.warn ? "text-amber-200" : "text-slate-500"}`}>{t.sub}</dd>
                </div>
              ))}
            </dl>
            <div className="mt-4 grid gap-4 lg:grid-cols-2">
              <RouteList date={date} crewId={r.crew.id} stops={r.stops} />
              <TileMap line yard={yard} pins={r.list.flatMap((v, i) => (r.pts[i] ? [{ ...(r.pts[i] as Pt), label: String(i + 1), color: divisionHex(v.job.division), title: `${i + 1}. ${clientName(v.customer)}`, href: `/admin/crm/visits/${v.id}`, dim: v.status === "completed" }] : []))} />
            </div>
            <p className={hint}>Distances are straight-line estimates with a road allowance, not turn-by-turn directions. Good for comparing routes, not for promising arrival times.</p>
          </Panel>
        );
      })}
    </div>
  );
}
