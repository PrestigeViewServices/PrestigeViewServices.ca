import Link from "next/link";
import { notFound } from "next/navigation";
import { Check, Clock, ListChecks, Smartphone, Trash2 } from "lucide-react";
import { getDb } from "@/lib/db";
import { NotConfigured } from "@/components/admin/not-configured";
import { Badge, PageHeader, Panel, adminBtn } from "@/components/admin/page-header";
import { ActionForm, SubmitButton } from "@/components/admin/crm/action-form";
import { ActivityList } from "@/components/admin/crm/activity-list";
import { ConfirmBox } from "@/components/admin/crm/confirm-box";
import { VisitEditor } from "@/components/admin/crm/visit-editor";
import { btnDanger, btnGhost, hint, input, label } from "@/components/admin/crm/styles";
import { getCrmActor } from "@/lib/crm/access";
import { activityFor } from "@/lib/crm/activity";
import { clientName } from "@/lib/crm/client-shared";
import { dayTime, mapsLink, money, oneLineAddress } from "@/lib/crm/format";
import { dispatchGate, refreshDispatchStatusFor } from "@/lib/crm/dispatch-tasks";
import { dispatchPeopleOf, doneByLabel } from "@/lib/crm/dispatch-tasks-shared";
import { pickerPeople } from "@/lib/crm/people";
import { assigneeNames, toAssignees } from "@/lib/crm/people-shared";
import { torontoDay } from "@/lib/crm/quote-shared";
import { confirmationPreview } from "@/lib/crm/reminders";
import { VISIT_BADGE, VISIT_CLOSED, VISIT_STATUS_LABEL, checklistToText, dayLong, hoursLabel, personMinutes, toChecks, windowLabel } from "@/lib/crm/schedule-shared";
import { invoiceVisitsAction } from "../../invoice-actions";
import { addTimeAction, deleteTimeAction, moveVisitAction, visitStatusAction } from "../../job-actions";
import { clearReplyAction, openThreadAction } from "../../message-actions";
import { sendToDispatchAction } from "../../dispatch-actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Visit" };

export default async function VisitPage({ params }: { params: Promise<{ id: string }> }) {
  const db = getDb();
  if (!db) return <NotConfigured service="Database" reason="The CRM needs the database." envVars={["DATABASE_URL"]} />;
  const { id } = await params;
  // Did the crew tick it done in PVS Dispatch? Quick, and silent when Dispatch is off or slow.
  await refreshDispatchStatusFor(db, [id]);
  const v = await db.crmVisit.findUnique({
    where: { id },
    include: {
      job: { select: { id: true, number: true, title: true, status: true, kind: true, billing: true } },
      invoice: { select: { id: true, number: true, status: true } },
      customer: { select: { id: true, firstName: true, lastName: true, companyName: true, kind: true, phone: true } },
      property: true,
      crew: { select: { name: true } },
      lines: { orderBy: { sort: "asc" } },
      timeEntries: { orderBy: { startedAt: "asc" } },
      stop: { select: { id: true, status: true, plan: { select: { id: true, published: true, date: true } } } },
    },
  });
  if (!v) notFound();
  const [picker, confirm, gate] = await Promise.all([pickerPeople(db), confirmationPreview(db, v.id), dispatchGate(db)]);
  const [actor, activity, crews, catalog] = await Promise.all([
    getCrmActor(),
    activityFor(db, [{ entityType: "CrmVisit", entityId: id }], 40),
    db.crew.findMany({ where: { active: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.crmCatalogItem.findMany({ where: { active: true }, orderBy: [{ category: "asc" }, { sort: "asc" }, { name: "asc" }], select: { id: true, name: true, description: true, category: true, unitPriceCents: true, unitCostCents: true, taxable: true } }),
  ]);
  const owner = actor?.kind === "owner";
  const closed = VISIT_CLOSED.includes(v.status);
  const locked = closed || v.job.status !== "active";
  const checks = toChecks(v.checklist);
  const mins = personMinutes(v.timeEntries);
  const running = v.timeEntries.some((t) => !t.endedAt);
  const needsDay = !v.date || v.status === "skipped";
  const dispatchPeople = dispatchPeopleOf(v.assignees).length;
  const canSendToDispatch = gate.configured && gate.switchOn && !gate.jobsOnCrm && !closed && !v.dispatchSentAt;

  return (
    <div className="space-y-5">
      <PageHeader
        title={v.title}
        meta={<Badge cls={VISIT_BADGE[v.status]}>{VISIT_STATUS_LABEL[v.status]}</Badge>}
        description={
          <>
            <Link href={`/admin/crm/clients/${v.customer.id}`} className="text-slate-200 hover:text-white">{clientName(v.customer)}</Link>
            {" · "}
            <Link href={`/admin/crm/jobs/${v.job.id}`} className="text-slate-200 hover:text-white">Job #{v.job.number}</Link>
            {` · ${v.date ? dayLong(v.date) : "Not scheduled"}${windowLabel(v.windowStart, v.windowEnd) ? `, ${windowLabel(v.windowStart, v.windowEnd)}` : ""}${v.crew ? ` · ${v.crew.name}` : ""}${assigneeNames(v.assignees) ? ` · ${assigneeNames(v.assignees)}` : ""}`}
          </>
        }
        actions={<Link href={v.date ? `/admin/crm/schedule?view=day&d=${v.date}` : "/admin/crm/schedule"} className={adminBtn.secondary}>Schedule</Link>}
      />

      {needsDay && !closed && v.job.status === "active" && (
        <div className="rounded-lg border border-amber-400/25 bg-amber-400/[0.07] p-3">
          <p className="text-[13.5px] font-semibold text-amber-100">{v.status === "skipped" ? "The crew skipped this visit. Pick a new day to rebook it." : "This visit has no day yet."}</p>
          {v.status === "skipped" && v.crewNote && <p className="mt-0.5 text-[13px] text-amber-100/90">Crew note: {v.crewNote}</p>}
          <ActionForm action={moveVisitAction} className="mt-2">
            <input type="hidden" name="id" value={v.id} />
            <div className="flex flex-wrap items-end gap-2">
              <div><label className={label} htmlFor="rebook-date">Day</label><input id="rebook-date" type="date" name="date" required min={torontoDay()} className={input} /></div>
              <div>
                <label className={label} htmlFor="rebook-crew">Crew</label>
                <select id="rebook-crew" name="crewId" className={input} defaultValue={v.crewId ?? ""}>
                  <option value="">No crew yet</option>
                  {crews.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </div>
              <SubmitButton className={`${adminBtn.primary} h-10`}>Book it</SubmitButton>
            </div>
          </ActionForm>
        </div>
      )}

      {v.dispatchDoneAt && !closed && (
        <div className="rounded-lg border border-emerald-400/30 bg-emerald-400/10 p-3">
          <p className="flex items-center gap-1.5 text-[13.5px] font-semibold text-emerald-100">
            <ListChecks className="h-4 w-4" /> {doneByLabel(v.dispatchDoneBy)} ({dayTime(v.dispatchDoneAt)})
          </p>
          <p className="mt-0.5 text-[12.5px] text-emerald-100/80">The visit is not marked complete yet, and the client has not been told. Check it, then mark it complete.</p>
          <ActionForm action={visitStatusAction} quiet className="mt-2">
            <input type="hidden" name="id" value={v.id} /><input type="hidden" name="op" value="complete" />
            <SubmitButton className={adminBtn.primary}><Check className="h-4 w-4" /> Mark complete</SubmitButton>
          </ActionForm>
        </div>
      )}

      {v.clientReply && !closed && (
        <div className={`mb-5 rounded-lg border p-3 ${v.clientReply === "reschedule" ? "border-rose-400/30 bg-rose-400/10" : "border-emerald-400/30 bg-emerald-400/10"}`}>
          <p className={`text-[13.5px] font-medium ${v.clientReply === "reschedule" ? "text-rose-100" : "text-emerald-100"}`}>
            {v.clientReply === "reschedule" ? "The client asked for a new time" : "The client confirmed this visit"}
            {v.clientReplyAt ? ` (${dayTime(v.clientReplyAt)})` : ""}
          </p>
          {v.clientReply === "reschedule" && <p className="mt-0.5 text-[12.5px] text-rose-100/80">Call or message them, then move the visit below. Moving it clears this and stops any reminder still waiting for the old day.</p>}
          <div className="mt-2 flex flex-wrap gap-2">
            <ActionForm action={openThreadAction} quiet><input type="hidden" name="customerId" value={v.customer.id} /><SubmitButton className={adminBtn.secondary}>Open the conversation</SubmitButton></ActionForm>
            <ActionForm action={clearReplyAction} quiet><input type="hidden" name="visitId" value={v.id} /><SubmitButton className={btnGhost}>{v.clientReply === "reschedule" ? "Dealt with, clear this" : "Clear"}</SubmitButton></ActionForm>
          </div>
        </div>
      )}

      <div className="grid gap-5 xl:grid-cols-[1fr_320px]">
        <div className="space-y-5">
          <Panel title="Status">
            <div className="flex flex-wrap gap-2">
              {!closed && (
                <>
                  <ActionForm action={visitStatusAction} quiet><input type="hidden" name="id" value={v.id} /><input type="hidden" name="op" value="complete" /><SubmitButton className={adminBtn.primary}><Check className="h-4 w-4" /> Mark complete</SubmitButton></ActionForm>
                  {v.status !== "skipped" && (
                    <ActionForm action={visitStatusAction} quiet><input type="hidden" name="id" value={v.id} /><input type="hidden" name="op" value="skip" /><SubmitButton className={adminBtn.secondary}>Skip, rebook later</SubmitButton></ActionForm>
                  )}
                  <ActionForm action={visitStatusAction} confirm="Cancel this visit? It comes off the schedule and the crew app.">
                    <input type="hidden" name="id" value={v.id} /><input type="hidden" name="op" value="cancel" /><SubmitButton className={btnDanger}>Cancel visit</SubmitButton>
                  </ActionForm>
                </>
              )}
              {closed && (
                <ActionForm action={visitStatusAction}><input type="hidden" name="id" value={v.id} /><input type="hidden" name="op" value="reopen" /><SubmitButton className={adminBtn.secondary}>Reopen</SubmitButton></ActionForm>
              )}
            </div>
            <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1.5 text-[13px] sm:grid-cols-3">
              <div><dt className="text-slate-500">On my way</dt><dd className="text-slate-200">{v.onMyWayAt ? dayTime(v.onMyWayAt) : "Not yet"}</dd></div>
              <div><dt className="text-slate-500">Started</dt><dd className="text-slate-200">{v.startedAt ? dayTime(v.startedAt) : "Not yet"}</dd></div>
              <div><dt className="text-slate-500">Completed</dt><dd className="text-slate-200">{v.completedAt ? `${dayTime(v.completedAt)}${v.completedByName ? ` by ${v.completedByName}` : ""}` : "Not yet"}</dd></div>
            </dl>
            {v.status === "completed" && (
              <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-white/[0.06] pt-3 text-[13px]">
                {v.invoice ? (
                  <span className="text-slate-300">Billed on <Link href={`/admin/crm/invoices/${v.invoice.id}`} className="text-primary hover:underline">invoice #{v.invoice.number}</Link>{v.invoice.status === "draft" ? " (draft, not sent yet)" : ""}</span>
                ) : v.job.billing === "fixed" ? (
                  <span className="text-slate-400">Part of a fixed-price job. It is billed from the <Link href={`/admin/crm/jobs/${v.job.id}`} className="text-primary hover:underline">job page</Link>.</span>
                ) : v.subtotalCents > 0 ? (
                  <ActionForm action={invoiceVisitsAction} quiet>
                    <input type="hidden" name="visitId" value={v.id} />
                    <SubmitButton className={adminBtn.secondary}>Invoice this visit ({money(v.subtotalCents)})</SubmitButton>
                  </ActionForm>
                ) : (
                  <span className="text-slate-400">Nothing to bill on this visit.</span>
                )}
              </div>
            )}
            <p className={`${hint} flex items-center gap-1.5`}>
              <Smartphone className="h-3.5 w-3.5" />
              {v.stop
                ? `On the crew app${v.stop.plan.published ? "" : " as a draft plan, not visible to the crew yet"}. Changes here reach their phone on its next refresh.`
                : v.date && v.crewId
                  ? "Not on the crew app yet. Send the day from the schedule or the route page."
                  : "Needs a day and a crew before it can be sent to the crew app."}
            </p>
            {gate.configured && (v.dispatchState || canSendToDispatch) && (
              <div className={`${hint} flex flex-wrap items-center gap-x-2 gap-y-1.5`}>
                <ListChecks className="h-3.5 w-3.5" />
                {v.dispatchState === "sent" && <span>On the PVS Dispatch To-do list{v.dispatchSyncedAt ? ` (checked ${dayTime(v.dispatchSyncedAt)})` : ""}.</span>}
                {v.dispatchState === "closed" && <span>Taken off the PVS Dispatch To-do list.</span>}
                {v.dispatchState === "error" && <span className="text-amber-200">{v.dispatchError ?? "PVS Dispatch could not be reached. It will try again."}</span>}
                {!v.dispatchState && canSendToDispatch && (
                  <>
                    <span>{dispatchPeople ? "Not on PVS Dispatch yet." : "Pick Dispatch people below, save, then send it."}</span>
                    {dispatchPeople > 0 && (
                      <ActionForm action={sendToDispatchAction} confirm="Send this visit to the PVS Dispatch To-do list of the people on it?">
                        <input type="hidden" name="visitId" value={v.id} />
                        <SubmitButton className={btnGhost}>Send to Dispatch</SubmitButton>
                      </ActionForm>
                    )}
                  </>
                )}
                {v.stop && v.dispatchState === "sent" && <span className="w-full text-amber-200">It is on the website crew app too, so the crew sees it twice.</span>}
              </div>
            )}
          </Panel>

          {v.job.status === "active" && !closed && confirm && (
            <Panel title="Booking confirmation" subtitle="Tell the client the day and the arrival window">
              <ConfirmBox visitId={v.id} preview={confirm} sentAt={v.confirmSentAt} sentVia={v.confirmSentVia} />
            </Panel>
          )}

          <Panel title={locked ? "Visit details (read only)" : "Visit details"}>
            <VisitEditor
              visitId={v.id}
              locked={locked}
              showCost={owner}
              crews={crews}
              people={picker.people}
              peopleSource={picker.source}
              peopleProblem={picker.problem}
              catalog={catalog}
              initial={{
                title: v.title, date: v.date, crewId: v.crewId, windowStart: v.windowStart, windowEnd: v.windowEnd, durationMin: v.durationMin,
                instructions: v.instructions, officeNote: v.officeNote, checklist: checklistToText(v.checklist),
                assignees: toAssignees(v.assignees),
                lines: v.lines.map((l) => ({ name: l.name, description: l.description, qtyHundredths: l.qtyHundredths, unitPriceCents: l.unitPriceCents, unitCostCents: l.unitCostCents, taxable: l.taxable })),
              }}
            />
          </Panel>

          {(v.photoUrls.length > 0 || v.crewNote) && (
            <Panel title="From the crew">
              {v.crewNote && <p className="whitespace-pre-wrap text-[13.5px] text-slate-200">{v.crewNote}</p>}
              {v.photoUrls.length > 0 && (
                <ul className="mt-2 grid grid-cols-3 gap-2 sm:grid-cols-4">
                  {v.photoUrls.map((u) => (
                    <li key={u}>
                      <a href={u} target="_blank" rel="noreferrer" className="block overflow-hidden rounded-md border border-white/[0.08]">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={u} alt="Photo from the crew" loading="lazy" className="aspect-square w-full object-cover" />
                      </a>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
          )}
        </div>

        <div className="space-y-5">
          <Panel title="Where">
            {v.property ? (
              <>
                <a href={mapsLink(v.property)} target="_blank" rel="noreferrer" className="text-[13.5px] text-slate-200 hover:text-white">{oneLineAddress(v.property)}</a>
                <dl className="mt-2 space-y-1 text-[12.5px]">
                  {v.property.gateCode && <div className="flex gap-2"><dt className="text-slate-500">Gate code</dt><dd className="text-slate-200">{v.property.gateCode}</dd></div>}
                  {v.property.petNotes && <div className="flex gap-2"><dt className="text-slate-500">Pets</dt><dd className="text-slate-200">{v.property.petNotes}</dd></div>}
                  {v.property.accessNotes && <div className="flex gap-2"><dt className="text-slate-500">Access</dt><dd className="text-slate-200">{v.property.accessNotes}</dd></div>}
                </dl>
              </>
            ) : (
              <p className="text-[13px] text-amber-200">No property on this visit.</p>
            )}
            {v.customer.phone && <a href={`tel:${v.customer.phone}`} className="mt-2 block text-[13px] text-slate-400 hover:text-white">{v.customer.phone}</a>}
          </Panel>

          {checks.length > 0 && (
            <Panel title="Checklist" subtitle={`${checks.filter((c) => c.done).length} of ${checks.length} ticked`}>
              <ul className="space-y-1.5">
                {checks.map((c, i) => (
                  <li key={i} className="flex items-start gap-2 text-[13px]">
                    <span className={`mt-0.5 grid h-4 w-4 shrink-0 place-items-center rounded-sm border ${c.done ? "border-emerald-400/50 bg-emerald-400/20 text-emerald-200" : "border-white/20"}`}>{c.done && <Check className="h-3 w-3" />}</span>
                    <span className={c.done ? "text-slate-200" : "text-slate-400"}>{c.label}{c.done && c.by ? <span className="text-slate-500"> · {c.by}</span> : null}</span>
                  </li>
                ))}
              </ul>
            </Panel>
          )}

          <Panel title="Time on site" icon={<Clock className="h-4 w-4 text-slate-500" />} subtitle={mins ? `${hoursLabel(mins)} of crew time${running ? ", clock running" : ""}` : running ? "Clock running" : v.timeEntries.length ? "Under a minute logged" : "Nothing logged"}>
            {v.timeEntries.length > 0 && (
              <ul className="divide-y divide-white/[0.05]">
                {v.timeEntries.map((t) => (
                  <li key={t.id} className="flex items-center justify-between gap-2 py-2 text-[13px]">
                    <span className="min-w-0 text-slate-200">
                      {dayTime(t.startedAt)} to {t.endedAt ? dayTime(t.endedAt).split(", ").pop() : <span className="text-amber-200">running</span>}
                      <span className="block text-[12px] text-slate-500">{t.people} {t.people === 1 ? "person" : "people"} · {t.source === "crew" ? "crew app" : "office"}{t.byName ? `, ${t.byName}` : ""}{t.note ? ` · ${t.note}` : ""}</span>
                    </span>
                    <ActionForm action={deleteTimeAction} confirm="Remove this time entry?" quiet>
                      <input type="hidden" name="visitId" value={v.id} /><input type="hidden" name="entryId" value={t.id} />
                      <SubmitButton className={btnGhost}><Trash2 className="h-3.5 w-3.5" /><span className="sr-only">Remove</span></SubmitButton>
                    </ActionForm>
                  </li>
                ))}
              </ul>
            )}
            <ActionForm action={addTimeAction} resetOnOk className="mt-2 border-t border-white/[0.06] pt-3">
              <input type="hidden" name="visitId" value={v.id} />
              <p className="mb-1.5 text-[12px] font-medium text-slate-400">Add time by hand</p>
              <div className="grid grid-cols-2 gap-2">
                <div className="col-span-2"><label className="sr-only" htmlFor="time-date">Day</label><input id="time-date" type="date" name="date" required defaultValue={v.date ?? torontoDay()} className={input} /></div>
                <div><label className={label} htmlFor="time-start">Start</label><input id="time-start" type="time" name="start" required className={input} /></div>
                <div><label className={label} htmlFor="time-end">End</label><input id="time-end" type="time" name="end" required className={input} /></div>
                <div><label className={label} htmlFor="time-people">People</label><input id="time-people" name="people" inputMode="numeric" defaultValue="1" className={input} /></div>
                <div><label className={label} htmlFor="time-note">Note</label><input id="time-note" name="note" className={input} maxLength={200} /></div>
              </div>
              <SubmitButton className={`${adminBtn.secondary} mt-2`}>Add time</SubmitButton>
            </ActionForm>
          </Panel>

          <Panel title="Activity">
            <ActivityList rows={activity} />
          </Panel>
        </div>
      </div>
    </div>
  );
}
