import { closeStormAction, unpublishStormAction } from "@/app/admin/pass-advisor/events/actions";
import { ActionForm, SubmitButton } from "@/components/admin/crm/action-form";
import { btnDanger } from "@/components/admin/crm/styles";
import { adminBtn } from "@/components/admin/page-header";
import { cn } from "@/lib/utils";

/**
 * The two buttons on an event page that change something for good: closing
 * the event, and pulling its dispatch back from the crews. Each asks first.
 */

/** "Close event". Only offered once the log is saved: closing works out the review from it. */
export function CloseEventButton({ stormId, ready }: { stormId: string; ready: boolean }) {
  if (!ready) {
    return (
      <p className="text-[13px] leading-snug text-slate-400">
        Save what was actually done first. Closing the event compares that log with the plan, so it needs the log.
      </p>
    );
  }
  return (
    <ActionForm
      action={closeStormAction}
      confirm="Close this event? The review is worked out from the log as it is now, and the log can no longer be changed afterwards."
    >
      <input type="hidden" name="stormId" value={stormId} />
      <SubmitButton className={cn(adminBtn.primary, "h-11 px-5 text-[14px]")}>Close event and show the review</SubmitButton>
    </ActionForm>
  );
}

/** "Unpublish from crews": the dispatch disappears from the crew app. The plan and the log are untouched. */
export function UnpublishButton({ stormId }: { stormId: string }) {
  return (
    <ActionForm action={unpublishStormAction} confirm="Unpublish this dispatch? Crews will stop seeing it in the crew app right away.">
      <input type="hidden" name="stormId" value={stormId} />
      <SubmitButton className={cn(btnDanger, "h-11 px-4")}>Unpublish from crews</SubmitButton>
    </ActionForm>
  );
}
