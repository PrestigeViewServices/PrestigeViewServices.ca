import Link from "next/link";
import { getDb } from "@/lib/db";
import { NotConfigured } from "@/components/admin/not-configured";
import { Badge, PageHeader, Panel, adminBtn } from "@/components/admin/page-header";
import { ActionForm, SubmitButton } from "@/components/admin/crm/action-form";
import { JobberImportPanel } from "@/components/admin/crm/jobber-import-panel";
import { OwnerOnly } from "@/components/admin/crm/owner-only";
import { hint, input, label, textarea } from "@/components/admin/crm/styles";
import { setModuleSourceAction } from "@/app/admin/crm/actions";
import { checkDispatchAction, runDispatchNowAction, setDispatchTasksAction } from "@/app/admin/crm/dispatch-actions";
import { SETTING_PEOPLE, SETTING_SWITCH } from "@/lib/crm/dispatch-tasks";
import { DISPATCH_WINDOW_AFTER, toDispatchPeople } from "@/lib/crm/dispatch-tasks-shared";
import { bridgeReadiness } from "@/lib/dispatch-bridge";
import { saveLabourRateAction, saveYardAction } from "@/app/admin/crm/job-actions";
import { saveFollowUpsAction, saveQuoteTermsAction, setMessagingModeAction } from "@/app/admin/crm/quote-actions";
import { linksConfigured } from "@/lib/crm/links";
import { messagingMode } from "@/lib/crm/messaging";
import { DEFAULT_QUOTE_TERMS } from "@/lib/crm/quote-shared";
import { followUpSettings } from "@/lib/crm/quotes";
import { getCrmActor } from "@/lib/crm/access";
import { dayTime } from "@/lib/crm/format";
import { jobberImportStatus } from "@/lib/crm/jobber-import";
import { labourRateCents } from "@/lib/crm/jobs";
import { centsToInput } from "@/lib/crm/quote-math";
import { cleanYard } from "@/lib/crm/schedule-shared";
import { CRM_MODULES, LIVE_MODULES, MODULE_HELP, MODULE_LABEL, getSetting, moduleSources } from "@/lib/crm/settings";
import { jobberConnectionStatus } from "@/lib/jobber";

export const dynamic = "force-dynamic";
export const metadata = { title: "CRM settings" };

export default async function CrmSettingsPage() {
  const db = getDb();
  if (!db) return <NotConfigured service="Database" reason="The CRM needs the database." envVars={["DATABASE_URL"]} />;
  const actor = await getCrmActor();
  if (actor?.kind !== "owner") return <OwnerOnly what="CRM settings" />;

  const [sources, status, connection, runs, mode, followUps, terms, yardRaw, labourRate, dispatchSwitch, dispatchPeopleRaw] = await Promise.all([
    moduleSources(db),
    jobberImportStatus(db),
    jobberConnectionStatus(db).catch(() => ({ connected: false })),
    db.crmSyncRun.findMany({ orderBy: { startedAt: "desc" }, take: 8 }),
    messagingMode(db),
    followUpSettings(db),
    getSetting<string>(db, "quotes.defaultTerms", DEFAULT_QUOTE_TERMS),
    getSetting<unknown>(db, "routes.yard", null),
    labourRateCents(db),
    getSetting<string>(db, SETTING_SWITCH, "off"),
    getSetting<{ at?: unknown; people?: unknown } | null>(db, SETTING_PEOPLE, null),
  ]);
  // Only whether each part is in place. No value is read into the page.
  const bridge = bridgeReadiness();
  const bridgeReady = bridge.production && bridge.address && bridge.secret;
  const dispatchOn = dispatchSwitch === "on";
  const dispatchPeople = toDispatchPeople(dispatchPeopleRaw?.people);
  const dispatchPeopleAt = typeof dispatchPeopleRaw?.at === "string" ? new Date(dispatchPeopleRaw.at) : null;
  const bridgeParts = [
    { name: "Live site", ok: bridge.production, fix: "This only works on the live site. Previews and test copies never reach PVS Dispatch." },
    { name: "Dispatch address", ok: bridge.address, fix: "DISPATCH_SUPABASE_URL and DISPATCH_SUPABASE_KEY are missing in Vercel (the same pair the one sign-in uses)." },
    { name: "Shared secret", ok: bridge.secret, fix: bridge.secretTooShort ? "PVS_BRIDGE_SECRET is too short. Use 40 or more random characters, the same value in Vercel and in Dispatch." : "PVS_BRIDGE_SECRET is missing in Vercel (Production only). Use the same value as in Dispatch." },
  ];
  const yard = cleanYard(yardRaw);
  // Only whether each key is present. Values are never read into the page.
  const ready = [
    { name: "Client links", ok: linksConfigured(), fix: "Add CRM_LINK_SECRET in Vercel (any long random text, 32+ characters). Without it no quote link can be made." },
    { name: "Email", ok: !!process.env.RESEND_API_KEY, fix: "RESEND_API_KEY is missing in Vercel." },
    { name: "Texts", ok: !!(process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN && process.env.TWILIO_FROM_NUMBER), fix: "The three Twilio keys are missing in Vercel. Email still works without them." },
    { name: "Where test copies go", ok: !!(process.env.OWNER_NOTIFY_EMAIL ?? "").trim(), fix: "OWNER_NOTIFY_EMAIL is missing, so test messages are saved in the outbox but not emailed to you." },
  ];

  return (
    <div className="max-w-4xl space-y-6">
      <PageHeader title="CRM settings" description="Where each part of the business is run from, messages to clients, and the Jobber import." />

      <Panel title="Who runs what" subtitle="Jobber stays in charge of each module until you switch it here">
        <ul className="divide-y divide-white/[0.05]">
          {CRM_MODULES.map((m) => {
            const live = LIVE_MODULES.includes(m);
            const onCrm = sources[m] === "crm";
            return (
              <li key={m} className="py-4 first:pt-0 last:pb-0">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-[14px] font-medium text-white">{MODULE_LABEL[m]}</p>
                  <Badge cls={onCrm ? "border-emerald-400/30 bg-emerald-400/10 text-emerald-200" : "border-sky-400/30 bg-sky-400/10 text-sky-200"}>
                    {onCrm ? "Run from the CRM" : "Run from Jobber"}
                  </Badge>
                  {!live && <Badge>Not built yet</Badge>}
                </div>
                <p className="mt-1 text-[12.5px] text-slate-400">{MODULE_HELP[m]}</p>
                {live && (
                  <ActionForm action={setModuleSourceAction} className="mt-3">
                    <input type="hidden" name="module" value={m} />
                    <input type="hidden" name="source" value={onCrm ? "jobber" : "crm"} />
                    <div className="flex flex-wrap items-center gap-2">
                      {!onCrm && <input name="confirm" className={input + " max-w-[220px]"} placeholder="Type SWITCH to confirm" aria-label="Type SWITCH to confirm" autoComplete="off" />}
                      <SubmitButton className={adminBtn.secondary}>{onCrm ? "Hand back to Jobber" : "Switch to the CRM"}</SubmitButton>
                    </div>
                  </ActionForm>
                )}
              </li>
            );
          })}
        </ul>
      </Panel>

      <Panel title="Messages to clients" subtitle="Texts and emails the CRM sends: quotes, follow-ups, reminders and inbox replies">
        <div className="flex flex-wrap items-center gap-2">
          <Badge cls={mode === "live" ? "border-emerald-400/30 bg-emerald-400/10 text-emerald-200" : "border-amber-400/30 bg-amber-400/10 text-amber-200"}>
            {mode === "live" ? "Live: clients receive messages" : "Test mode: clients receive nothing"}
          </Badge>
          <Link href="/admin/crm/outbox" className="text-[12.5px] text-slate-400 underline hover:text-white">See the outbox</Link>
          <Link href="/admin/crm/messages" className="text-[12.5px] text-slate-400 underline hover:text-white">Reminders, wording and text number setup</Link>
        </div>
        <p className="mt-2 text-[12.5px] leading-relaxed text-slate-400">
          In test mode every message is written exactly as the client would get it, then delivered to you instead, marked TEST. Going live
          only affects modules that are run from the CRM above: a module still on Jobber always stays in test. No texts go out between
          8 p.m. and 8 a.m. Service texts (booking confirmations, visit reminders, quotes, invoices, receipts and inbox replies) go to
          any client with a mobile number unless they replied STOP, and only when staff send them or an automation is switched on.
          Promotional texts (review requests, quote follow-ups) only go to clients who agreed to texts. Every text starts with the
          business name and says how to opt out. This is our reading of Canada&apos;s anti-spam law, not legal advice — confirm with a
          lawyer.
        </p>
        <ul className="mt-3 space-y-1.5 text-[13px]">
          {ready.map((r) => (
            <li key={r.name} className="flex items-start gap-2">
              <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${r.ok ? "bg-emerald-400" : "bg-amber-400"}`} />
              <span className="text-slate-200">
                {r.name}: {r.ok ? "ready" : <span className="text-amber-200">{r.fix}</span>}
              </span>
            </li>
          ))}
        </ul>
        <ActionForm action={setMessagingModeAction} className="mt-4 border-t border-white/[0.06] pt-4">
          <input type="hidden" name="mode" value={mode === "live" ? "test" : "live"} />
          <div className="flex flex-wrap items-center gap-2">
            {mode !== "live" && <input name="confirm" className={input + " max-w-[220px]"} placeholder="Type GO LIVE to confirm" aria-label="Type GO LIVE to confirm" autoComplete="off" />}
            <SubmitButton className={adminBtn.secondary}>{mode === "live" ? "Back to test mode" : "Go live"}</SubmitButton>
          </div>
        </ActionForm>
      </Panel>

      <Panel title="Automatic quote follow-ups" subtitle="A nudge when a sent quote has not been approved. Off until you switch it on.">
        <ActionForm action={saveFollowUpsAction}>
          <label className="flex min-h-9 items-center gap-2 text-[13.5px] text-slate-200">
            <input type="checkbox" name="on" defaultChecked={followUps.on} className="h-4 w-4 accent-blue-500" />
            Send follow-ups automatically
          </label>
          <div className="mt-3 grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="fu-days" className={label}>Days after the quote was sent</label>
              <input id="fu-days" name="days" defaultValue={followUps.days.join(", ")} placeholder="3, 7, 14" inputMode="numeric" className={input} />
              <p className={hint}>Up to five. Each quote gets one follow-up per day listed, then they stop.</p>
            </div>
            <div className="space-y-1 pt-5">
              <label className="flex min-h-9 items-center gap-2 text-[13.5px] text-slate-200">
                <input type="checkbox" name="email" defaultChecked={followUps.email} className="h-4 w-4 accent-blue-500" />
                By email
              </label>
              <label className="flex min-h-9 items-center gap-2 text-[13.5px] text-slate-200">
                <input type="checkbox" name="sms" defaultChecked={followUps.sms} className="h-4 w-4 accent-blue-500" />
                By text (only clients who agreed to texts: a follow-up counts as promotional)
              </label>
            </div>
          </div>
          <SubmitButton className={adminBtn.secondary + " mt-3"}>Save follow-ups</SubmitButton>
          <p className={hint}>
            They stop the moment a quote is approved, archived, expired or has changes requested, and can be switched off on any single quote.
            The check runs once a day, so a follow-up goes out the morning after it comes due.
          </p>
        </ActionForm>
      </Panel>

      <Panel title="Default quote terms" subtitle="Every new quote starts with this text. It can be changed on each quote.">
        <ActionForm action={saveQuoteTermsAction}>
          <textarea name="terms" rows={4} maxLength={3000} defaultValue={terms} aria-label="Default quote terms" className={textarea} />
          <SubmitButton className={adminBtn.secondary + " mt-2"}>Save terms</SubmitButton>
        </ActionForm>
      </Panel>

      <Panel title="Routes and job costing" subtitle="Used on the Routes page and on every job. Only the owner sees labour cost.">
        <div className="grid gap-5 sm:grid-cols-2">
          <ActionForm action={saveYardAction}>
            <p className="text-[13px] font-semibold text-white">Yard</p>
            <p className={hint}>Where the trucks leave from and come back to, so the first and last leg count in route distance. {yard ? `Now: ${yard.label}.` : "Not set: routes start at the first stop."}</p>
            <div className="mt-2 grid grid-cols-[1fr_130px] gap-2">
              <div><label className={label} htmlFor="yard-street">Street address</label><input id="yard-street" name="streetAddress" className={input} placeholder="123 Example Rd" /></div>
              <div><label className={label} htmlFor="yard-city">Town</label><input id="yard-city" name="city" className={input} placeholder="Petawawa" /></div>
            </div>
            <details className="mt-2">
              <summary className="cursor-pointer text-[12px] text-slate-400 hover:text-white">Address not found? Enter map coordinates</summary>
              <div className="mt-2 grid grid-cols-2 gap-2">
                <div><label className={label} htmlFor="yard-lat">Latitude</label><input id="yard-lat" name="lat" inputMode="decimal" className={input} placeholder="45.9" /></div>
                <div><label className={label} htmlFor="yard-lng">Longitude</label><input id="yard-lng" name="lng" inputMode="decimal" className={input} placeholder="-77.28" /></div>
              </div>
            </details>
            <div className="mt-2 flex flex-wrap gap-2">
              <SubmitButton className={adminBtn.secondary}>Save yard</SubmitButton>
              {yard && <SubmitButton name="clear" value="1" className={adminBtn.secondary}>Remove</SubmitButton>}
            </div>
          </ActionForm>
          <ActionForm action={saveLabourRateAction}>
            <p className="text-[13px] font-semibold text-white">Cost of one crew hour</p>
            <p className={hint}>What one person costs you for one hour, with payroll costs loaded in. Job pages multiply it by time on site to show labour cost and what is left after labour. Leave empty to switch it off.</p>
            <div className="mt-2 max-w-[160px]">
              <label className={label} htmlFor="labour-rate">Dollars per hour</label>
              <input id="labour-rate" name="rate" inputMode="decimal" className={input} defaultValue={labourRate ? centsToInput(labourRate) : ""} placeholder="28.50" />
            </div>
            <SubmitButton className={adminBtn.secondary + " mt-2"}>Save</SubmitButton>
          </ActionForm>
        </div>
      </Panel>

      <Panel title="PVS Dispatch" subtitle="Put booked visits on the Dispatch app's schedule, where people are given to them">
        <div className="flex flex-wrap items-center gap-2">
          <Badge cls={dispatchOn && bridgeReady ? "border-emerald-400/30 bg-emerald-400/10 text-emerald-200" : "border-sky-400/30 bg-sky-400/10 text-sky-200"}>
            {dispatchOn ? (bridgeReady ? "Sending jobs to Dispatch" : "Switched on, but not connected") : "Not sending"}
          </Badge>
          {dispatchPeopleAt && <span className="text-[12.5px] text-slate-400">Last list: {dispatchPeople.length} {dispatchPeople.length === 1 ? "person" : "people"}, {dayTime(dispatchPeopleAt)}</span>}
        </div>
        <ul className="mt-3 space-y-1.5 text-[13px]">
          {bridgeParts.map((r) => (
            <li key={r.name} className="flex items-start gap-2">
              <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${r.ok ? "bg-emerald-400" : "bg-amber-400"}`} />
              <span className="text-slate-200">{r.name}: {r.ok ? "ready" : <span className="text-amber-200">{r.fix}</span>}</span>
            </li>
          ))}
        </ul>
        <p className="mt-3 text-[12.5px] leading-relaxed text-slate-400">
          A visit goes over when it is booked from yesterday to {DISPATCH_WINDOW_AFTER} days ahead, as one task with nobody on it yet. People are
          given to it in the app&apos;s Schedule, and their names show back here. Move it or change it here and the same task follows (the people
          stay); cancel or finish it here and it comes off.
          {sources.jobs === "crm" ? " Jobs are run from the CRM, so every such visit goes." : " While Jobs is run from Jobber, only visits or days that staff send with Send to Dispatch go."}
        </p>
        <p className="mt-2 text-[12.5px] leading-relaxed text-slate-400">
          Dispatch gets the job number, the client's name, the service, the address, the day and window, the instructions, access and pet notes, the checklist and, as a hint, the Crew Team people picked here. Never prices,
          the client&apos;s phone or email, the gate code or the office note. When the crew ticks a task done in Dispatch, the visit shows
          &quot;Done in Dispatch&quot; here. It is not marked complete and the client gets nothing until staff press Mark complete.
        </p>
        <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-white/[0.06] pt-4">
          <ActionForm action={checkDispatchAction}><SubmitButton className={adminBtn.secondary}>Check connection</SubmitButton></ActionForm>
          <ActionForm
            action={setDispatchTasksAction}
            confirm={dispatchOn ? "Stop sending jobs to PVS Dispatch? Tasks already there stay." : "Start sending jobs to PVS Dispatch? Booked visits show up in the app's Schedule, waiting for people."}
          >
            <input type="hidden" name="mode" value={dispatchOn ? "off" : "on"} />
            <SubmitButton className={dispatchOn ? adminBtn.secondary : adminBtn.primary}>{dispatchOn ? "Stop sending" : "Send jobs to Dispatch"}</SubmitButton>
          </ActionForm>
          {dispatchOn && bridgeReady && (
            <ActionForm action={runDispatchNowAction}><SubmitButton className={adminBtn.secondary}>Send now</SubmitButton></ActionForm>
          )}
        </div>
        <p className={hint}>Do not also send the same day to the website crew app, or the crew sees the job twice.</p>
      </Panel>

      <Panel title="Import from Jobber" subtitle="One way: reads from Jobber, never writes to it. Safe to run as often as you like.">
        <JobberImportPanel initial={status} connected={connection.connected} />
        <p className="mt-4 text-[12.5px] leading-relaxed text-slate-500">
          Brings everything across as real records you can open and work with here: clients, properties, products and services
          (into the catalog), requests, quotes, jobs, visits, and invoices with what was paid on them. Each record keeps its Jobber
          number where that number is free. After the first run it refreshes itself once a day, and running it again never makes a
          second copy.
        </p>
        <p className="mt-2 text-[12.5px] leading-relaxed text-slate-500">
          Nothing it brings over contacts a client. Quotes from Jobber are never followed up automatically, invoices from Jobber
          are never chased automatically or copied to QuickBooks, and visits from Jobber get no reminder from here while Jobs is
          still run from Jobber. A job that repeated in Jobber arrives as one job with the visits Jobber booked: set its repeat
          here when you move Jobs to the CRM, so nothing is booked twice.
        </p>
      </Panel>

      <Panel title="Import history">
        {runs.length === 0 ? (
          <p className="text-[13px] text-slate-500">No imports yet.</p>
        ) : (
          <ul className="divide-y divide-white/[0.05] text-[13px]">
            {runs.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2 first:pt-0 last:pb-0">
                <span className="text-slate-200">
                  {r.source === "jobber" ? "Jobber" : "CSV file"} <span className="text-slate-500">· {dayTime(r.startedAt)} · {r.startedBy ?? "someone"}</span>
                </span>
                <Badge cls={r.status === "done" ? "border-emerald-400/30 bg-emerald-400/10 text-emerald-200" : r.status === "failed" ? "border-rose-400/30 bg-rose-400/10 text-rose-200" : undefined}>
                  {r.status === "done" ? "Finished" : r.status === "failed" ? "Stopped" : "Running"}
                </Badge>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <Panel title="Who can do what">
        <ul className="space-y-1.5 text-[13px] text-slate-400">
          <li><strong className="text-slate-200">Owner:</strong> everything, including this page, imports, exports and archiving clients.</li>
          <li><strong className="text-slate-200">Office:</strong> clients, properties, notes, files, requests, quotes and the price list. They do not see your costs or margins. No settings, imports, exports or sign-in management.</li>
          <li><strong className="text-slate-200">Crew lead and crew:</strong> the crew app with their PIN. They only see their own day.</li>
        </ul>
        <Link href="/admin/account" className={adminBtn.secondary + " mt-3"}>Manage sign-ins and roles</Link>
      </Panel>
    </div>
  );
}
