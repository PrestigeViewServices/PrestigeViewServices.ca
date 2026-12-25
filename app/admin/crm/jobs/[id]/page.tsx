import Link from "next/link";
import { notFound } from "next/navigation";
import { CalendarPlus } from "lucide-react";
import { getDb } from "@/lib/db";
import { NotConfigured } from "@/components/admin/not-configured";
import { Badge, PageHeader, Panel, adminBtn } from "@/components/admin/page-header";
import { ActionForm, SubmitButton } from "@/components/admin/crm/action-form";
import { ActivityList } from "@/components/admin/crm/activity-list";
import { InstallmentsEditor } from "@/components/admin/crm/installments-editor";
import { ConfirmBox } from "@/components/admin/crm/confirm-box";
import { JobEditor } from "@/components/admin/crm/job-editor";
import { btnDanger, btnGhost, hint, input } from "@/components/admin/crm/styles";
import { getCrmActor, requireCrm } from "@/lib/crm/access";
import { activityFor } from "@/lib/crm/activity";
import { clientName } from "@/lib/crm/client-shared";
import { day, mapsLink, money, oneLineAddress } from "@/lib/crm/format";
import { INVOICE_BADGE, INVOICE_LABEL, invoiceView } from "@/lib/crm/invoice-shared";
import { centsToInput } from "@/lib/crm/quote-math";
import { jobCosting, labourRateCents } from "@/lib/crm/jobs";
import { refreshDispatchStatusFor } from "@/lib/crm/dispatch-tasks";
import { peopleChoices } from "@/lib/crm/people";
import { appPeopleLabel } from "@/lib/crm/dispatch-tasks-shared";
import { assigneeNames, toAssignees, whoLabel } from "@/lib/crm/people-shared";
import { presetChoices } from "@/lib/crm/presets";
import { confirmationPreview } from "@/lib/crm/reminders";
import { CATEGORY_BADGE, torontoDay } from "@/lib/crm/quote-shared";
import { DIVISION_LABEL, JOB_BADGE, JOB_STATUS_LABEL, VISIT_BADGE, VISIT_STATUS_LABEL, checklistToText, dayShort, hoursLabel, recurrenceLabel, windowLabel } from "@/lib/crm/schedule-shared";
import { depositInvoiceAction, invoiceInstallmentAction, invoiceJobAction } from "../../invoice-actions";
import { addVisitAction, jobStateAction } from "../../job-actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Job" };

export default async function JobPage({ params }: { params: Promise<{ id: string }> }) {
  await requireCrm();
  const db = getDb();
  if (!db) return <NotConfigured service="Database" reason="The CRM needs the database." envVars={["DATABASE_URL"]} />;
  const { id } = await params;
  const job = await db.crmJob.findUnique({
    where: { id },
    include: {
      customer: { select: { id: true, firstName: true, lastName: true, companyName: true, kind: true, phone: true, properties: { where: { archivedAt: null }, orderBy: { createdAt: "asc" }, select: { id: true, streetAddress: true, street2: true, city: true } } } },
      property: true,
      crew: { select: { name: true } },
      quote: { select: { id: true, number: true, approvedName: true, approvedAt: true, depositCents: true } },
      lines: { orderBy: { sort: "asc" } },
    },
  });
  if (!job) notFound();
  const today = torontoDay();
  // What the crews ticked done in PVS Dispatch. Quick, and silent when Dispatch is off or slow.
  await refreshDispatchStatusFor(db, (await db.crmVisit.findMany({ where: { jobId: id, dispatchState: { in: ["sent", "error"] } }, select: { id: true }, take: 200 })).map((v) => v.id));
  const [people, presets] = await Promise.all([peopleChoices(db), presetChoices(db)]);
  const [actor, activity, crews, catalog, upcoming, waiting, past, counts, costing, rate, invoices, installments, toInvoice] = await Promise.all([
    getCrmActor(),
    activityFor(db, [{ entityType: "CrmJob", entityId: id }], 40),
    db.crew.findMany({ where: { active: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.crmCatalogItem.findMany({ where: { active: true }, orderBy: [{ category: "asc" }, { sort: "asc" }, { name: "asc" }], select: { id: true, name: true, description: true, category: true, unitPriceCents: true, unitCostCents: true, taxable: true } }),
    db.crmVisit.findMany({ where: { jobId: id, date: { gte: today }, status: { notIn: ["cancelled", "skipped"] } }, orderBy: [{ date: "asc" }, { sortOrder: "asc" }], take: 8, select: { id: true, date: true, status: true, windowStart: true, windowEnd: true, confirmSentAt: true, confirmSentVia: true, assignees: true, crew: { select: { name: true } }, edited: true, pinned: true, dispatchDoneAt: true, dispatchState: true, dispatchPeople: true } }),
    db.crmVisit.findMany({ where: { jobId: id, OR: [{ date: null, status: "scheduled" }, { status: "skipped" }] }, orderBy: { createdAt: "asc" }, select: { id: true, date: true, status: true, crewNote: true } }),
    db.crmVisit.findMany({ where: { jobId: id, date: { lt: today }, status: { notIn: ["skipped"] } }, orderBy: { date: "desc" }, take: 6, select: { id: true, date: true, status: true, completedByName: true, dispatchDoneAt: true } }),
    db.crmVisit.groupBy({ by: ["status"], where: { jobId: id }, _count: true }),
    jobCosting(db, id),
    labourRateCents(db),
    db.crmInvoice.findMany({ where: { jobId: id }, orderBy: { number: "desc" }, take: 40, select: { id: true, number: true, kind: true, status: true, totalCents: true, paidCents: true, dueDate: true } }),
    db.crmInstallment.findMany({ where: { jobId: id, status: { not: "cancelled" } }, orderBy: [{ dueDate: "asc" }, { sort: "asc" }], select: { id: true, label: true, dueDate: true, amountCents: true, taxable: true, status: true, invoice: { select: { id: true, number: true } } } }),
    db.crmVisit.aggregate({ where: { jobId: id, status: "completed", invoiceId: null, subtotalCents: { gt: 0 } }, _count: true, _sum: { subtotalCents: true } }),
  ]);
  const fixed = job.billing === "fixed";
  // The next visit with a day on it that has not started: the one a booking confirmation is about.
  const nextVisit = upcoming.find((u) => u.date && u.status === "scheduled") ?? null;
  const confirm = nextVisit && job.status === "active" ? await confirmationPreview(db, nextVisit.id) : null;
  const unpricedLines = job.lines.filter((l) => l.unitPriceCents === 0).length;
  const contractCents = job.lines.reduce((a, l) => a + Math.round((l.qtyHundredths * l.unitPriceCents) / 100), 0);
  const billedStandard = invoices.some((i) => i.kind === "standard" && i.status !== "void");
  const openInstallments = installments.filter((i) => i.status === "scheduled");
  const hasDeposit = invoices.some((i) => i.kind === "deposit" && i.status !== "void");
  const owner = actor?.kind === "owner";
  const locked = job.status !== "active";
  const n = (s: string) => counts.find((c) => c.status === s)?._count ?? 0;
  const openCount = n("scheduled") + n("on_my_way") + n("in_progress");

  return (
    <div className="space-y-5">
      <PageHeader
        title={`Job #${job.number}`}
        meta={
          <>
            <Badge cls={JOB_BADGE[job.status] ?? JOB_BADGE.active}>{JOB_STATUS_LABEL[job.status] ?? job.status}</Badge>
            <Badge cls={CATEGORY_BADGE[job.division] ?? CATEGORY_BADGE.other}>{DIVISION_LABEL[job.division as keyof typeof DIVISION_LABEL] ?? job.division}</Badge>
          </>
        }
        description={
          <>
            <Link href={`/admin/crm/clients/${job.customer.id}`} className="text-slate-200 hover:text-white">{clientName(job.customer)}</Link>
            {` · ${recurrenceLabel(job)}${job.crew ? ` · ${job.crew.name}` : ""}${assigneeNames(job.assignees) ? ` · ${assigneeNames(job.assignees)}` : ""}`}
          </>
        }
        actions={
          <>
            {job.quote && <Link href={`/admin/crm/quotes/${job.quote.id}`} className={adminBtn.secondary}>Quote #{job.quote.number}</Link>}
            <Link href="/admin/crm/schedule" className={adminBtn.secondary}>Schedule</Link>
          </>
        }
      />

      {waiting.length > 0 && job.status === "active" && (
        <div className="rounded-lg border border-amber-400/25 bg-amber-400/[0.07] p-3">
          <p className="text-[13.5px] font-semibold text-amber-100">{waiting.length === 1 ? "1 visit needs a day" : `${waiting.length} visits need a day`}</p>
          <ul className="mt-1.5 space-y-1">
            {waiting.map((v) => (
              <li key={v.id} className="text-[13px] text-amber-100/90">
                <Link href={`/admin/crm/visits/${v.id}`} className="underline decoration-amber-300/40 underline-offset-2 hover:text-white">
                  {v.status === "skipped" ? `Skipped${v.date ? ` on ${dayShort(v.date)}` : ""}${v.crewNote ? `: ${v.crewNote}` : ""}` : "Not scheduled yet"}
                </Link>
              </li>
            ))}
          </ul>
          <p className="mt-1.5 text-[12px] text-amber-100/70">Open the visit to set a day, or drag it from Unscheduled on the schedule.</p>
        </div>
      )}

      {unpricedLines > 0 && job.status === "active" && (
        <div className="rounded-lg border border-amber-400/25 bg-amber-400/[0.07] p-3">
          <p className="text-[13.5px] font-semibold text-amber-100">{unpricedLines === 1 ? "1 line on this job has no price" : `${unpricedLines} lines on this job have no price`}</p>
          <p className="mt-0.5 text-[12.5px] text-amber-100/80">It is at $0.00, so the job total is too low. Type the price on the line under Job details and save. Presets leave a price empty when no price is on file for that service.</p>
        </div>
      )}

      <div className="grid gap-5 xl:grid-cols-[1fr_320px]">
        <Panel title={locked ? "Job details (read only until reopened)" : "Job details"}>
          <JobEditor
            jobId={job.id}
            locked={locked}
            showCost={owner}
            crews={crews}
            people={people}
            presets={presets}
            catalog={catalog}
            properties={job.customer.properties}
            initial={{
              title: job.title, division: job.division, propertyId: job.propertyId, kind: job.kind, repeat: job.repeat, intervalDays: job.intervalDays,
              startDate: job.startDate, endDate: job.endDate, crewId: job.crewId, windowStart: job.windowStart, windowEnd: job.windowEnd, durationMin: job.durationMin,
              checklist: checklistToText(job.checklist), instructions: job.instructions, billing: job.billing, notes: job.notes,
              assignees: toAssignees(job.assignees),
              lines: job.lines.map((l) => ({ name: l.name, description: l.description, qtyHundredths: l.qtyHundredths, unitPriceCents: l.unitPriceCents, unitCostCents: l.unitCostCents, taxable: l.taxable })),
            }}
          />
        </Panel>

        <div className="space-y-5">
          {job.status === "active" && (
            <Panel title="Booking confirmation" subtitle={nextVisit ? "For the next visit" : undefined}>
              {nextVisit && confirm ? (
                <ConfirmBox visitId={nextVisit.id} preview={confirm} sentAt={nextVisit.confirmSentAt} sentVia={nextVisit.confirmSentVia} showWhen />
              ) : (
                <p className="text-[13px] text-slate-400">No visit with a day is coming up, so there is nothing to confirm yet. Once a visit has a day, the text and email can be sent from here or from the visit. Nothing is ever sent on its own.</p>
              )}
            </Panel>
          )}
          <Panel title="Visits" subtitle={`${n("completed")} done · ${openCount} to go${n("skipped") ? ` · ${n("skipped")} skipped` : ""}`}>
            {upcoming.length === 0 ? (
              <p className="text-[13px] text-slate-400">{job.status === "active" ? "No visits booked ahead." : "No upcoming visits."}</p>
            ) : (
              <ul className="divide-y divide-white/[0.05]">
                {upcoming.map((v) => (
                  <li key={v.id}>
                    <Link href={`/admin/crm/visits/${v.id}`} className="flex items-center justify-between gap-2 py-2 text-[13.5px] text-slate-100 hover:text-white">
                      <span className="min-w-0">
                        <span className="block">{v.date ? dayShort(v.date) : "No day"}{v.edited || v.pinned ? <span className="ml-1.5 text-[11px] text-sky-300" title="Moved or edited by hand">changed</span> : null}{v.dispatchDoneAt && v.status !== "completed" ? <span className="ml-1.5 text-[11px] text-emerald-300">done in Dispatch</span> : null}</span>
                        <span className="block truncate text-[12px] text-slate-500">{[windowLabel(v.windowStart, v.windowEnd), whoLabel(v.crew?.name, v.assignees)].filter(Boolean).join(" · ")}</span>
                        {appPeopleLabel(v) && <span className={`block truncate text-[12px] ${appPeopleLabel(v)!.needs ? "text-amber-200" : "text-slate-400"}`}>{appPeopleLabel(v)!.text}</span>}
                      </span>
                      <Badge cls={VISIT_BADGE[v.status]}>{VISIT_STATUS_LABEL[v.status]}</Badge>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
            {job.kind === "recurring" && job.status === "active" && <p className={hint}>Repeating visits are kept about ten weeks ahead and topped up every day.</p>}
            {past.length > 0 && (
              <details className="mt-3">
                <summary className="cursor-pointer text-[12.5px] text-slate-400 hover:text-white">Recent visits</summary>
                <ul className="mt-1 divide-y divide-white/[0.05]">
                  {past.map((v) => (
                    <li key={v.id}>
                      <Link href={`/admin/crm/visits/${v.id}`} className="flex items-center justify-between gap-2 py-2 text-[13px] text-slate-300 hover:text-white">
                        <span>{v.date ? dayShort(v.date) : "No day"}{v.completedByName ? <span className="text-slate-500"> · {v.completedByName}</span> : null}{v.dispatchDoneAt && v.status !== "completed" ? <span className="ml-1.5 text-[11px] text-emerald-300">done in Dispatch, mark complete</span> : null}</span>
                        <Badge cls={VISIT_BADGE[v.status]}>{VISIT_STATUS_LABEL[v.status]}</Badge>
                      </Link>
                    </li>
                  ))}
                </ul>
              </details>
            )}
            {!locked && (
              <ActionForm action={addVisitAction} resetOnOk className="mt-3 border-t border-white/[0.06] pt-3">
                <input type="hidden" name="jobId" value={job.id} />
                <label className="mb-1 block text-[12px] font-medium text-slate-400" htmlFor="add-visit-date">Add an extra visit</label>
                <div className="flex gap-2">
                  <input id="add-visit-date" type="date" name="date" className={input} />
                  <SubmitButton className={`${adminBtn.secondary} h-10 shrink-0`}><CalendarPlus className="h-4 w-4" /> Add</SubmitButton>
                </div>
                <p className={hint}>No date = it waits in Unscheduled.</p>
              </ActionForm>
            )}
          </Panel>

          <Panel title="Billing" subtitle={fixed ? (installments.length ? "Fixed price, paid on a schedule" : "Fixed price, one invoice") : "Billed for each finished visit"}>
            {!fixed && (
              toInvoice._count > 0 ? (
                <ActionForm action={invoiceJobAction} quiet>
                  <input type="hidden" name="jobId" value={job.id} />
                  <SubmitButton className={`${adminBtn.primary} w-full justify-center`}>Invoice {toInvoice._count} finished visit{toInvoice._count === 1 ? "" : "s"} ({money(toInvoice._sum.subtotalCents ?? 0)})</SubmitButton>
                </ActionForm>
              ) : (
                <p className="text-[13px] text-slate-400">Nothing waiting to be invoiced.</p>
              )
            )}
            {fixed && installments.length === 0 && (
              billedStandard ? (
                <p className="text-[13px] text-slate-400">This job has been invoiced.</p>
              ) : (
                <ActionForm action={invoiceJobAction} quiet>
                  <input type="hidden" name="jobId" value={job.id} />
                  <SubmitButton className={`${adminBtn.primary} w-full justify-center`}>Create invoice ({money(contractCents)} before tax)</SubmitButton>
                </ActionForm>
              )
            )}
            {fixed && installments.length > 0 && (
              <ul className="divide-y divide-white/[0.05]">
                {installments.map((it) => (
                  <li key={it.id} className="flex items-center justify-between gap-2 py-2 text-[13px] first:pt-0">
                    <span className="min-w-0">
                      <span className="block truncate text-slate-200">{it.label}</span>
                      <span className="block text-[12px] text-slate-500">{dayShort(it.dueDate)} · {money(it.amountCents)}{it.taxable ? " + HST" : ""}</span>
                    </span>
                    {it.invoice ? (
                      <Link href={`/admin/crm/invoices/${it.invoice.id}`} className="shrink-0 text-[12.5px] text-primary hover:underline">Invoice #{it.invoice.number}</Link>
                    ) : (
                      <ActionForm action={invoiceInstallmentAction} quiet className="shrink-0">
                        <input type="hidden" name="installmentId" value={it.id} /><input type="hidden" name="jobId" value={job.id} />
                        <SubmitButton className={btnGhost}>Invoice now</SubmitButton>
                      </ActionForm>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {fixed && installments.length > 0 && openInstallments.length > 0 && <p className={hint}>Each payment becomes a draft invoice a few days before its date. Nothing is sent until you send it.</p>}

            {invoices.length > 0 && (
              <div className="mt-3 border-t border-white/[0.06] pt-3">
                <p className="mb-1 text-[12px] font-medium text-slate-400">Invoices for this job</p>
                <ul className="divide-y divide-white/[0.05]">
                  {invoices.map((i) => {
                    const view = invoiceView(i, today);
                    return (
                      <li key={i.id}>
                        <Link href={`/admin/crm/invoices/${i.id}`} className="flex items-center justify-between gap-2 py-2 text-[13px] text-slate-200 hover:text-white">
                          <span className="flex min-w-0 flex-wrap items-center gap-1.5">#{i.number}{i.kind === "deposit" ? " deposit" : ""} <Badge cls={INVOICE_BADGE[view]}>{INVOICE_LABEL[view]}</Badge></span>
                          <span className="shrink-0 tabular-nums">{money(i.totalCents)}</span>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}

            {fixed && !billedStandard && (
              <details className="mt-3 border-t border-white/[0.06] pt-3" open={false}>
                <summary className="cursor-pointer text-[12.5px] text-slate-400 hover:text-white">{installments.length ? "Change the payment schedule" : "Split into scheduled payments"}</summary>
                <div className="mt-2">
                  <InstallmentsEditor
                    jobId={job.id}
                    jobTitle={job.title}
                    contractCents={Math.max(0, contractCents - installments.filter((i) => i.status === "invoiced").reduce((a, i) => a + i.amountCents, 0))}
                    today={today}
                    initial={openInstallments.map((i) => ({ label: i.label, dueDate: i.dueDate, amountCents: i.amountCents, taxable: i.taxable }))}
                  />
                </div>
              </details>
            )}

            {!hasDeposit && job.status === "active" && (
              <details className="mt-3 border-t border-white/[0.06] pt-3">
                <summary className="cursor-pointer text-[12.5px] text-slate-400 hover:text-white">Ask for a deposit{job.quote && job.quote.depositCents > 0 ? ` (quote says ${money(job.quote.depositCents)})` : ""}</summary>
                <ActionForm action={depositInvoiceAction} quiet className="mt-2">
                  <input type="hidden" name="jobId" value={job.id} />
                  <div className="flex gap-2">
                    <input name="amount" aria-label="Deposit amount" inputMode="decimal" className={input} defaultValue={job.quote && job.quote.depositCents > 0 ? centsToInput(job.quote.depositCents) : ""} placeholder="250.00" />
                    <SubmitButton className={`${adminBtn.secondary} h-10 shrink-0`}>Draft deposit invoice</SubmitButton>
                  </div>
                  <p className={hint}>When it is paid, the money sits as client credit and comes off the next invoice you apply it to.</p>
                </ActionForm>
              </details>
            )}
          </Panel>

          <Panel title="Job costing" subtitle="From completed visits and time on site">
            <dl className="space-y-1.5 text-[13.5px]">
              <div className="flex justify-between"><dt className="text-slate-400">{job.billing === "fixed" ? "Fixed price" : "Earned so far"}</dt><dd className="tabular-nums text-slate-100">{money(costing.revenueCents)}</dd></div>
              <div className="flex justify-between"><dt className="text-slate-400">Crew time</dt><dd className="tabular-nums text-slate-100">{costing.personMinutes ? hoursLabel(costing.personMinutes) : "None logged"}</dd></div>
              <div className="flex justify-between"><dt className="text-slate-400">Revenue per crew hour</dt><dd className="font-semibold tabular-nums text-white">{costing.perHourCents != null ? money(costing.perHourCents) : "n/a"}</dd></div>
              {owner && costing.labourCents > 0 && (
                <>
                  <div className="flex justify-between"><dt className="text-slate-400">Labour cost</dt><dd className="tabular-nums text-slate-100">{money(costing.labourCents)}</dd></div>
                  <div className="flex justify-between border-t border-white/[0.06] pt-1.5"><dt className="text-slate-300">After labour</dt><dd className={`font-semibold tabular-nums ${costing.revenueCents - costing.labourCents >= 0 ? "text-emerald-300" : "text-rose-300"}`}>{money(costing.revenueCents - costing.labourCents)}</dd></div>
                </>
              )}
            </dl>
            {owner && rate === 0 && <p className={hint}>Set your hourly labour cost in <Link href="/admin/crm/settings" className="text-primary hover:underline">CRM Settings</Link> to see profit after labour.</p>}
            <p className={hint}>Time comes from the crew pressing Start and Done, or from entries the office adds on a visit.</p>
          </Panel>

          <Panel title="Where">
            {job.property ? (
              <a href={mapsLink(job.property)} target="_blank" rel="noreferrer" className="text-[13.5px] text-slate-200 hover:text-white">{oneLineAddress(job.property)}</a>
            ) : (
              <p className="text-[13px] text-amber-200">No property set. The crew will not get an address.</p>
            )}
            {job.customer.phone && <a href={`tel:${job.customer.phone}`} className="mt-1 block text-[13px] text-slate-400 hover:text-white">{job.customer.phone}</a>}
            {job.property && job.property.lat == null && <p className={hint}>This address has no map pin, so it will not show on the map or count in route distance. Set the pin on the client page.</p>}
          </Panel>

          {job.quote && (
            <Panel title="Approved quote">
              <p className="text-[13px] text-slate-300">{job.quote.approvedName ?? "Unknown"} · {day(job.quote.approvedAt)}</p>
              {job.quote.depositCents > 0 && <p className="mt-1 text-[13px] text-amber-200">Deposit due: {money(job.quote.depositCents)}</p>}
            </Panel>
          )}

          <Panel title="Close or archive">
            <div className="flex flex-wrap gap-2">
              {job.status === "active" && (
                <ActionForm action={jobStateAction} confirm={openCount ? `Close this job? ${openCount} visit${openCount === 1 ? "" : "s"} still to do will be cancelled and taken off the crew app.` : "Close this job?"}>
                  <input type="hidden" name="id" value={job.id} /><input type="hidden" name="op" value="close" />
                  <SubmitButton className={btnDanger}>Close job</SubmitButton>
                </ActionForm>
              )}
              {job.status === "completed" && (
                <>
                  <ActionForm action={jobStateAction}><input type="hidden" name="id" value={job.id} /><input type="hidden" name="op" value="reopen" /><SubmitButton className={adminBtn.secondary}>Reopen</SubmitButton></ActionForm>
                  <ActionForm action={jobStateAction}><input type="hidden" name="id" value={job.id} /><input type="hidden" name="op" value="archive" /><SubmitButton className={btnGhost}>Archive</SubmitButton></ActionForm>
                </>
              )}
              {job.status === "archived" && (
                <ActionForm action={jobStateAction}><input type="hidden" name="id" value={job.id} /><input type="hidden" name="op" value="unarchive" /><SubmitButton className={adminBtn.secondary}>Restore</SubmitButton></ActionForm>
              )}
            </div>
            <p className={hint}>Nothing is deleted. Completed visits, photos and time stay on file.</p>
          </Panel>

          <Panel title="Activity">
            <ActivityList rows={activity} />
          </Panel>
        </div>
      </div>
    </div>
  );
}
