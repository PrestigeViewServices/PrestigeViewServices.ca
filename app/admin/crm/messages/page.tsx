import Link from "next/link";
import { BellRing, Clock, MessageSquareText, Star, Trash2 } from "lucide-react";
import { getDb } from "@/lib/db";
import { NotConfigured } from "@/components/admin/not-configured";
import { Badge, PageHeader, Panel, adminBtn } from "@/components/admin/page-header";
import { ActionForm, SubmitButton } from "@/components/admin/crm/action-form";
import { TemplateEditor } from "@/components/admin/crm/template-editor";
import { btnGhost, chip, chipOn, hint, input, label, textarea } from "@/components/admin/crm/styles";
import { automationAction, deleteRuleAction, deleteSavedReplyAction, reminderTimingAction, saveReviewAction, saveRuleAction, saveSavedReplyAction } from "@/app/admin/crm/message-actions";
import { getCrmActor, requireCrm } from "@/lib/crm/access";
import { siteOrigin } from "@/lib/crm/links";
import {
  AUTOMATION_HELP,
  AUTOMATION_LABEL,
  AUTOMATIONS,
  DEFAULT_TEMPLATES,
  isTemplateKind,
  ruleLabel,
  SMS_ONLY,
  TEMPLATE_AUTOMATION,
  TEMPLATE_KINDS,
  TEMPLATE_LABEL,
  type MsgChannel,
  type TemplateKind,
} from "@/lib/crm/message-shared";
import { messagingMode } from "@/lib/crm/messaging";
import { automationOn, loadRules, reminderTiming, reviewSettings } from "@/lib/crm/reminders";
import { DIVISIONS } from "@/lib/crm/schedule-shared";
import { moduleSource } from "@/lib/crm/settings";

export const dynamic = "force-dynamic";
export const metadata = { title: "Reminders and wording" };

const ON = "border-emerald-400/30 bg-emerald-400/10 text-emerald-200";
const OFF = "border-white/10 bg-white/[0.04] text-slate-400";

/** What the CRM sends by itself, when, and in what words. Owners change it; office staff can read it. */
export default async function MessagesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireCrm();
  const db = getDb();
  if (!db) return <NotConfigured service="Database" reason="The CRM needs the database." envVars={["DATABASE_URL"]} />;
  const actor = await getCrmActor();
  const owner = actor?.kind === "owner";
  const sp = await searchParams;
  const kind: TemplateKind = isTemplateKind(sp.t) ? sp.t : "visit_reminder_first";
  const division = (DIVISIONS as readonly string[]).includes(String(sp.div ?? "")) ? String(sp.div) : "";

  const [mode, jobsSource, switches, rules, timing, review, rows, saved] = await Promise.all([
    messagingMode(db),
    moduleSource(db, "jobs"),
    Promise.all(AUTOMATIONS.map(async (a) => [a, await automationOn(db, a)] as const)),
    loadRules(db),
    reminderTiming(db),
    reviewSettings(db),
    db.crmTemplate.findMany({ where: { kind } }),
    db.crmSavedReply.findMany({ orderBy: [{ sortOrder: "asc" }, { title: "asc" }], take: 50 }),
  ]);
  const live = mode === "live" && jobsSource === "crm";
  const twilio = !!(process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN && process.env.TWILIO_FROM_NUMBER);
  const webhook = (process.env.TWILIO_WEBHOOK_URL ?? "").trim() || `${siteOrigin()}/api/crm/twilio`;
  const general = rules.find((r) => r.division === "")!;
  const own = rules.filter((r) => r.division !== "");
  const free = DIVISIONS.filter((d) => !own.some((r) => r.division === d));
  const channels: MsgChannel[] = SMS_ONLY.includes(kind) ? ["sms"] : ["sms", "email"];
  const wording = (channel: MsgChannel) => {
    const mine = rows.find((r) => r.channel === channel && r.division === division);
    const generalRow = rows.find((r) => r.channel === channel && r.division === "");
    const base = DEFAULT_TEMPLATES[kind][channel];
    const use = mine ?? generalRow ?? null;
    return { subject: use?.subject ?? base?.subject ?? "", body: use?.body ?? base?.body ?? "", custom: !!mine };
  };
  const href = (t: string, d: string) => `/admin/crm/messages?t=${t}${d ? `&div=${d}` : ""}#wording`;

  return (
    <div className="max-w-4xl space-y-5">
      <PageHeader
        title="Reminders and wording"
        description="What the CRM sends clients by itself, when, and in what words"
        meta={<Badge cls={live ? ON : "border-amber-400/30 bg-amber-400/10 text-amber-200"}>{live ? "Reaching clients" : "Test only"}</Badge>}
        actions={<Link href="/admin/crm/inbox" className={adminBtn.secondary}>Inbox</Link>}
      />

      {!live && (
        <p className="rounded-lg border border-amber-400/20 bg-amber-400/[0.06] p-3 text-[12.5px] text-amber-100">
          {mode !== "live" ? "Messaging is in test mode" : "Jobs are still switched to Jobber"}, so anything switched on below goes to the owner marked TEST and never to a client. Use this to check timing and wording. {owner ? <Link href="/admin/crm/settings" className="underline">CRM Settings</Link> : "An owner"} changes that.
        </p>
      )}
      {!owner && <p className="text-[12.5px] text-slate-400">Only an owner sign-in can change what is on this page. You can manage saved replies at the bottom.</p>}

      <Panel title="Automatic messages" icon={<BellRing className="h-4 w-4 text-slate-500" />} subtitle="Each one is off until an owner switches it on">
        <ul className="divide-y divide-white/[0.05]">
          {switches.map(([a, on]) => (
            <li key={a} className="py-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[14px] font-medium text-white">{AUTOMATION_LABEL[a]}</span>
                <Badge cls={on ? ON : OFF}>{on ? "On" : "Off"}</Badge>
              </div>
              <p className="mt-1 text-[12.5px] text-slate-400">{AUTOMATION_HELP[a]}</p>
              {a === "review_request" && !review.url && <p className="mt-1 text-[12px] text-amber-200">No review link is set below, so nothing is sent even when this is on.</p>}
              {(a === "on_my_way" || a === "visit_reminder") && !twilio && <p className="mt-1 text-[12px] text-amber-200">Texting is not set up yet (the Twilio keys are missing in Vercel){a === "visit_reminder" ? ", so reminders go by email only" : ""}.</p>}
              {owner && (
                <ActionForm action={automationAction} className="mt-2">
                  <input type="hidden" name="automation" value={a} /><input type="hidden" name="on" value={on ? "0" : "1"} />
                  {on ? (
                    <SubmitButton className={adminBtn.secondary}>Switch off</SubmitButton>
                  ) : (
                    <div className="flex flex-wrap items-end gap-2">
                      <div>
                        <label className={label} htmlFor={`confirm-${a}`}>Type ON to confirm</label>
                        <input id={`confirm-${a}`} name="confirm" className={`${input} w-36`} autoComplete="off" />
                      </div>
                      <SubmitButton className={adminBtn.secondary}>Switch on</SubmitButton>
                    </div>
                  )}
                </ActionForm>
              )}
            </li>
          ))}
        </ul>
      </Panel>

      <Panel title="When visit reminders go out" icon={<Clock className="h-4 w-4 text-slate-500" />} subtitle="Hours before the start of the arrival window. Leave a box empty to skip that reminder.">
        <ul className="space-y-4">
          {[general, ...own].map((r) => (
            <li key={r.division || "all"} className="rounded-lg border border-white/[0.07] p-3">
              <p className="mb-2 text-[13.5px] font-medium text-white">{ruleLabel(r.division)}</p>
              <ActionForm action={saveRuleAction}>
                <input type="hidden" name="division" value={r.division} />
                <fieldset disabled={!owner} className="grid grid-cols-2 gap-3 disabled:opacity-70 sm:grid-cols-4">
                  <div>
                    <label className={label} htmlFor={`first-${r.division}`}>First reminder (hours)</label>
                    <input id={`first-${r.division}`} name="firstHours" type="number" min={1} max={336} inputMode="numeric" defaultValue={r.firstHours ?? ""} className={input} />
                  </div>
                  <div>
                    <label className={label} htmlFor={`second-${r.division}`}>Second reminder (hours)</label>
                    <input id={`second-${r.division}`} name="secondHours" type="number" min={1} max={336} inputMode="numeric" defaultValue={r.secondHours ?? ""} className={input} />
                  </div>
                  <label className="flex items-center gap-2 self-end pb-2 text-[13px] text-slate-200"><input type="checkbox" name="sms" defaultChecked={r.sms} className="h-4 w-4" /> By text</label>
                  <label className="flex items-center gap-2 self-end pb-2 text-[13px] text-slate-200"><input type="checkbox" name="email" defaultChecked={r.email} className="h-4 w-4" /> By email</label>
                </fieldset>
                {owner && <SubmitButton className={`${adminBtn.secondary} mt-3`}>Save times</SubmitButton>}
              </ActionForm>
              {owner && r.division && (
                <ActionForm action={deleteRuleAction} confirm={`Remove the separate times for ${ruleLabel(r.division).toLowerCase()}?`} className="mt-1">
                  <input type="hidden" name="division" value={r.division} />
                  <SubmitButton className={btnGhost}>Remove, follow the general times</SubmitButton>
                </ActionForm>
              )}
            </li>
          ))}
        </ul>
        {owner && free.length > 0 && (
          <details className="mt-4">
            <summary className="cursor-pointer text-[12.5px] font-medium text-slate-300">Give a service type its own times</summary>
            <ActionForm action={saveRuleAction} className="mt-3">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="col-span-2 sm:col-span-4">
                  <label className={label} htmlFor="new-rule-division">Service type</label>
                  <select id="new-rule-division" name="division" className={input} defaultValue={free[0]}>{free.map((d) => <option key={d} value={d}>{ruleLabel(d)}</option>)}</select>
                </div>
                <div>
                  <label className={label} htmlFor="new-first">First reminder (hours)</label>
                  <input id="new-first" name="firstHours" type="number" min={1} max={336} defaultValue={general.firstHours ?? ""} className={input} />
                </div>
                <div>
                  <label className={label} htmlFor="new-second">Second reminder (hours)</label>
                  <input id="new-second" name="secondHours" type="number" min={1} max={336} defaultValue={general.secondHours ?? ""} className={input} />
                </div>
                <label className="flex items-center gap-2 self-end pb-2 text-[13px] text-slate-200"><input type="checkbox" name="sms" defaultChecked className="h-4 w-4" /> By text</label>
                <label className="flex items-center gap-2 self-end pb-2 text-[13px] text-slate-200"><input type="checkbox" name="email" defaultChecked className="h-4 w-4" /> By email</label>
              </div>
              <SubmitButton className={`${adminBtn.secondary} mt-3`}>Add</SubmitButton>
            </ActionForm>
          </details>
        )}
        <div className="mt-4 border-t border-white/[0.06] pt-3">
          <p className="text-[13px] font-medium text-white">How the hours are read</p>
          <p className="mt-1 text-[12.5px] text-slate-400">
            {timing === "daily"
              ? "The CRM checks once each morning (about 10 a.m.). So 48 hours means two mornings before the visit and 24 hours means the morning before. A client who prefers one way of being reached gets only that one."
              : "The CRM checks every hour, so a reminder goes out within the hour it is due."}
          </p>
          {owner && (
            <ActionForm action={reminderTimingAction} className="mt-2">
              <input type="hidden" name="mode" value={timing === "daily" ? "exact" : "daily"} />
              <SubmitButton className={btnGhost}>{timing === "daily" ? "The site now runs the check every hour: go by the hour" : "Back to once each morning"}</SubmitButton>
              {timing === "daily" && <p className={hint}>Only switch this after the hourly check has been added to the site (it needs a paid Vercel plan). Until then, by-the-morning is the accurate setting.</p>}
            </ActionForm>
          )}
        </div>
      </Panel>

      <Panel title="Review requests" icon={<Star className="h-4 w-4 text-slate-500" />} subtitle="Where the link goes and how long to wait after a completed visit">
        <ActionForm action={saveReviewAction}>
          <fieldset disabled={!owner} className="grid gap-3 disabled:opacity-70 sm:grid-cols-[1fr_10rem]">
            <div>
              <label className={label} htmlFor="review-url">Your review link</label>
              <input id="review-url" name="url" type="url" defaultValue={review.url} className={input} placeholder="https://g.page/r/your-business/review" />
            </div>
            <div>
              <label className={label} htmlFor="review-delay">Hours to wait</label>
              <input id="review-delay" name="delayHours" type="number" min={0} max={168} defaultValue={review.delayHours} className={input} />
            </div>
          </fieldset>
          <p className={hint}>
            One request per client every 90 days at most, by the way they prefer to be reached. Clients who opted out of marketing email are not emailed.
            {timing === "daily" ? " While the site checks once each morning, a request that has to wait goes out with the next morning's run." : ""}
          </p>
          {owner && <SubmitButton className={`${adminBtn.secondary} mt-3`}>Save</SubmitButton>}
        </ActionForm>
      </Panel>

      <section id="wording" className="scroll-mt-20">
        <Panel title="Wording" icon={<MessageSquareText className="h-4 w-4 text-slate-500" />} subtitle="Pick a message, then change the words. Fields in double braces are filled in for each client.">
          <nav aria-label="Choose a message" className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-2">
            {TEMPLATE_KINDS.map((k) => <Link key={k} href={href(k, division)} className={k === kind ? chipOn : chip} aria-current={k === kind ? "page" : undefined}>{TEMPLATE_LABEL[k]}</Link>)}
          </nav>
          <nav aria-label="Choose a service type" className="-mx-1 mb-3 flex gap-2 overflow-x-auto px-1 pb-2">
            <Link href={href(kind, "")} className={division === "" ? chipOn : chip}>General wording</Link>
            {DIVISIONS.map((d) => <Link key={d} href={href(kind, d)} className={division === d ? chipOn : chip}>{ruleLabel(d)}</Link>)}
          </nav>
          <p className="mb-3 text-[12.5px] text-slate-400">
            {TEMPLATE_LABEL[kind]}{division ? ` for ${ruleLabel(division).toLowerCase()} visits` : ""}. {TEMPLATE_AUTOMATION[kind] ? <>Part of &ldquo;{AUTOMATION_LABEL[TEMPLATE_AUTOMATION[kind]]}&rdquo;.</> : "No switch: it only goes when someone presses Send confirmation on a visit."}
            {division ? " A service type without its own wording uses the general wording." : ""}
          </p>
          <div className="space-y-6">
            {channels.map((ch) => {
              const w = wording(ch);
              return (
                <div key={`${kind}-${ch}-${division}`}>
                  <p className="mb-2 text-[13px] font-semibold text-white">{ch === "sms" ? "Text" : "Email"} {w.custom ? <span className="font-normal text-sky-300">· changed</span> : null}</p>
                  <TemplateEditor kind={kind} channel={ch} division={division} subject={w.subject} body={w.body} custom={w.custom} canEdit={owner} />
                </div>
              );
            })}
          </div>
        </Panel>
      </section>

      <Panel title="Saved replies" subtitle="Quick answers for the inbox. {{name}} becomes the client's first name.">
        {saved.length === 0 && <p className="text-[13px] text-slate-400">None yet. Add the answers you type most often.</p>}
        <ul className="divide-y divide-white/[0.05]">
          {saved.map((r) => (
            <li key={r.id} className="py-3">
              <details>
                <summary className="cursor-pointer text-[13.5px] font-medium text-slate-100">{r.title}<span className="ml-2 font-normal text-slate-500">{r.body.length > 70 ? `${r.body.slice(0, 70)}…` : r.body}</span></summary>
                <ActionForm action={saveSavedReplyAction} className="mt-3">
                  <input type="hidden" name="id" value={r.id} />
                  <label className={label} htmlFor={`sr-title-${r.id}`}>Name</label>
                  <input id={`sr-title-${r.id}`} name="title" defaultValue={r.title} className={input} maxLength={80} />
                  <label className={`${label} mt-2`} htmlFor={`sr-body-${r.id}`}>Reply</label>
                  <textarea id={`sr-body-${r.id}`} name="body" rows={3} defaultValue={r.body} className={textarea} maxLength={2000} />
                  <SubmitButton className={`${adminBtn.secondary} mt-2`}>Save</SubmitButton>
                </ActionForm>
                <ActionForm action={deleteSavedReplyAction} confirm={`Remove the saved reply "${r.title}"?`} quiet className="mt-1">
                  <input type="hidden" name="id" value={r.id} />
                  <SubmitButton className={btnGhost}><Trash2 className="h-3.5 w-3.5" /> Remove</SubmitButton>
                </ActionForm>
              </details>
            </li>
          ))}
        </ul>
        <details className="mt-3 border-t border-white/[0.06] pt-3" open={saved.length === 0}>
          <summary className="cursor-pointer text-[12.5px] font-medium text-slate-300">Add a saved reply</summary>
          <ActionForm action={saveSavedReplyAction} resetOnOk className="mt-3">
            <label className={label} htmlFor="sr-new-title">Name</label>
            <input id="sr-new-title" name="title" className={input} maxLength={80} placeholder="Running late" />
            <label className={`${label} mt-2`} htmlFor="sr-new-body">Reply</label>
            <textarea id="sr-new-body" name="body" rows={3} className={textarea} maxLength={2000} placeholder="Hi {{name}}, we are running about 30 minutes behind today. Thanks for your patience." />
            <SubmitButton className={`${adminBtn.secondary} mt-2`}>Add</SubmitButton>
          </ActionForm>
        </details>
      </Panel>

      {owner && (
        <Panel title="Connecting your text number" subtitle="One-time setup in Twilio so client replies land in the inbox">
          <ol className="list-decimal space-y-1.5 pl-5 text-[13px] text-slate-300">
            <li>In Vercel, set <code className="text-slate-100">TWILIO_ACCOUNT_SID</code>, <code className="text-slate-100">TWILIO_AUTH_TOKEN</code> and <code className="text-slate-100">TWILIO_FROM_NUMBER</code> (your Canadian number), then redeploy. Status: <span className={twilio ? "text-emerald-300" : "text-amber-200"}>{twilio ? "all three are set" : "not set yet"}</span>.</li>
            <li>In Twilio, open the number, and under Messaging set &ldquo;A message comes in&rdquo; to Webhook, HTTP POST, with this address:<br /><code className="break-all text-slate-100">{webhook}</code></li>
            <li>Text the number from your own phone. It shows in the Inbox within a few seconds.</li>
          </ol>
          <p className={hint}>Requests that are not signed by Twilio with your auth token are refused. Never paste the keys anywhere but Vercel.</p>
        </Panel>
      )}
    </div>
  );
}
