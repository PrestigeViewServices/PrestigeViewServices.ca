import Link from "next/link";
import { AlertTriangle, ArrowRight, CheckCircle2, Eye, Printer, Send } from "lucide-react";
import { approveAction } from "@/app/admin/pass-advisor/actions";
import { CopyButton } from "@/components/admin/copy-button";
import { ActionForm, SubmitButton } from "@/components/admin/crm/action-form";
import { Panel } from "@/components/admin/page-header";
import { count, tapBtn, when } from "@/components/admin/pass-advisor/today-shared";
import { SCOUT_NAME, SCOUT_PATH } from "@/lib/pass-advisor/brand";
import type { AckRecord, StormRecord } from "@/lib/pass-advisor/server/records";
import { fmtDayTime } from "@/lib/pass-advisor/time";

function ApproveButton({ stormId, runId, label, primary }: { stormId: string; runId: string; label: string; primary: boolean }) {
  return (
    <ActionForm action={approveAction} confirm="Publish this plan to the crew app? Every crew member will see it.">
      <input type="hidden" name="stormId" value={stormId} />
      <input type="hidden" name="runId" value={runId} />
      <SubmitButton className={`${primary ? tapBtn.primary : tapBtn.secondary} w-full sm:w-auto`}>
        <Send className="h-4 w-4" />
        {label}
      </SubmitButton>
    </ActionForm>
  );
}

function ReadTally({ acks, crewTotal, now, tz }: { acks: AckRecord[]; crewTotal: number; now: number; tz: string }) {
  const everyone = crewTotal > 0 && acks.length >= crewTotal;
  return (
    <div>
      <p className="text-[14px] font-semibold text-white">
        <span className="tabular-nums">
          {acks.length} of {crewTotal}
        </span>{" "}
        crew have tapped "I read it"
        {everyone && <CheckCircle2 className="ml-1.5 inline h-4 w-4 text-emerald-400" />}
      </p>
      {acks.length === 0 ? (
        <p className="mt-0.5 text-[12.5px] text-slate-500">Nobody has confirmed yet.</p>
      ) : (
        <ul className="mt-1.5 space-y-1 text-[13px] text-slate-300">
          {acks.map((a) => (
            <li key={a.memberId} className="flex flex-wrap items-baseline justify-between gap-x-3">
              <span>
                {a.memberName}
                {a.crewName && <span className="text-slate-500">, {a.crewName}</span>}
              </span>
              <span className="text-[12px] tabular-nums text-slate-500">{when(a.at, now, tz)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * Block 17: approve. Nothing reaches the crews until a person taps the
 * button here. Shows what is published, who has read it, and whether the plan
 * has moved since. In shadow mode there is no button, only the reason why.
 * The group chat copy is always the CURRENT plan.
 */
export function TodayApprove({
  storm,
  runId,
  runIsForStorm,
  passCount,
  shadow,
  shadowRemaining,
  acks,
  crewTotal,
  changedSincePublish,
  groupText,
  now,
  tz,
}: {
  /** The open snow event, or null when there is none. */
  storm: StormRecord | null;
  runId: string;
  /** The newest plan belongs to this storm, so it is the one that would be published. */
  runIsForStorm: boolean;
  /** Passes in the current plan across both towns. */
  passCount: number;
  shadow: boolean;
  shadowRemaining: number;
  acks: AckRecord[];
  crewTotal: number;
  /** Set when the plan differs from the published one: whether it matters, and the lines that changed. */
  changedSincePublish: { material: boolean; lines: string[] } | null;
  /** The dispatch of the current plan as plain text, or "" when it could not be written. */
  groupText: string;
  now: number;
  tz: string;
}) {
  const dispatch = storm?.dispatch ?? null;
  const published = Boolean(storm && dispatch && storm.publishedAt != null);
  const printHref = storm ? `${SCOUT_PATH}/print?storm=${encodeURIComponent(storm.id)}` : `${SCOUT_PATH}/print`;

  return (
    <Panel title="Approve and publish" subtitle="Crews see nothing until you approve it here.">
      <div className="space-y-4">
        {shadow ? (
          <div className="rounded-md border border-sky-400/30 bg-sky-400/10 p-3">
            <p className="flex items-start gap-2 text-[14px] font-semibold leading-snug text-sky-100">
              <Eye className="mt-0.5 h-4 w-4 shrink-0" />
              Shadow mode: there is nothing to approve.
            </p>
            <p className="mt-1 text-[13px] leading-snug text-sky-100/90">
              {SCOUT_NAME} plans, you run the event your own way and log what was really done, and nothing is sent to crews.{" "}
              {shadowRemaining > 0 ? `${count(shadowRemaining, "more event", "more events")} to go.` : "This is the last one."}
            </p>
            <Link href={storm ? `${SCOUT_PATH}/events/${storm.id}` : `${SCOUT_PATH}/events`} className={`${tapBtn.secondary} mt-3`}>
              Open the event log
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        ) : !storm ? (
          <p className="text-[13.5px] text-slate-400">No snow event is open, so there is nothing to publish.</p>
        ) : (
          <>
            {published && dispatch && (
              <div className="rounded-md border border-emerald-400/30 bg-emerald-400/[0.07] p-3">
                <p className="flex items-start gap-2 text-[14px] font-semibold leading-snug text-emerald-100">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                  Version {dispatch.version} is published to crews
                </p>
                <p className="mt-0.5 text-[12.5px] text-emerald-100/80">
                  Approved by {dispatch.approvedBy}, {fmtDayTime(dispatch.approvedAt, tz)}
                </p>
                <div className="mt-3 border-t border-emerald-400/20 pt-3">
                  <ReadTally acks={acks} crewTotal={crewTotal} now={now} tz={tz} />
                </div>
              </div>
            )}

            {!published && dispatch && (
              <p className="text-[13px] leading-snug text-slate-400">
                Version {dispatch.version} was taken down, so crews see no plan right now. Approve to publish again.
              </p>
            )}

            {published && dispatch && changedSincePublish?.material && (
              <div className="rounded-md border border-amber-400/40 bg-amber-400/[0.08] p-3">
                <p className="flex items-start gap-2 text-[14px] font-semibold leading-snug text-amber-100">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
                  The plan has changed since version {dispatch.version} was published
                </p>
                {changedSincePublish.lines.length > 0 && (
                  <ul className="mt-1.5 space-y-1 text-[13px] leading-snug text-amber-50">
                    {changedSincePublish.lines.map((line, i) => (
                      <li key={i}>{line}</li>
                    ))}
                  </ul>
                )}
                <p className="mt-1.5 text-[12.5px] text-amber-100/80">Crews still see version {dispatch.version} until you approve again.</p>
              </div>
            )}

            {published && dispatch && changedSincePublish && !changedSincePublish.material && (
              <p className="text-[12.5px] leading-snug text-slate-500">
                The plan has been worked out again since version {dispatch.version}, with no change that matters. Crews still see
                version {dispatch.version}.
              </p>
            )}

            {!runIsForStorm ? (
              <p className="text-[13px] leading-snug text-slate-400">The newest plan is not for this snow event yet. Tap Refresh, then approve.</p>
            ) : passCount === 0 ? (
              <p className="text-[13px] leading-snug text-slate-400">This plan has no passes, so there is nothing to publish.</p>
            ) : !published ? (
              <ApproveButton stormId={storm.id} runId={runId} label="Approve and publish to crews" primary />
            ) : changedSincePublish?.material ? (
              <ApproveButton stormId={storm.id} runId={runId} label="Approve and publish the new plan" primary />
            ) : changedSincePublish ? (
              <ApproveButton stormId={storm.id} runId={runId} label="Publish the newest plan" primary={false} />
            ) : null}
          </>
        )}

        <div className="flex flex-wrap items-center gap-2 border-t border-white/[0.06] pt-4">
          {groupText && <CopyButton text={groupText} label="Copy for the group chat" variant="outline" size="md" />}
          <Link href={printHref} className={tapBtn.secondary}>
            <Printer className="h-4 w-4" />
            Print sheet
          </Link>
        </div>
        <p className="text-[12px] leading-snug text-slate-500">
          The copy is the plan on this screen right now
          {published && changedSincePublish ? ", which is newer than what crews see" : ""}. The print sheet is the published
          version when there is one, otherwise this plan marked as a draft.
        </p>
      </div>
    </Panel>
  );
}
