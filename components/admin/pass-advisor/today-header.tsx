import { RefreshCw } from "lucide-react";
import { refreshAction } from "@/app/admin/pass-advisor/actions";
import { ActionForm, SubmitButton } from "@/components/admin/crm/action-form";
import { PageHeader } from "@/components/admin/page-header";
import { tapBtn, when } from "@/components/admin/pass-advisor/today-shared";
import { SCOUT_NAME, SCOUT_TAGLINE } from "@/lib/pass-advisor/brand";

/**
 * Block 1: the name, when the plan was last worked out, and Refresh. Kept to
 * one row on a phone so the call below starts as high on the screen as it can.
 */
export function TodayHeader({
  updatedAt,
  now,
  tz,
  refreshNote,
}: {
  /** When the newest plan run was made, or null before the first one. */
  updatedAt: number | null;
  now: number;
  tz: string;
  /** Set when the page tried to refresh by itself and could not. */
  refreshNote: string | null;
}) {
  return (
    <PageHeader
      className="flex-row items-start justify-between"
      title={SCOUT_NAME}
      description={
        <>
          {SCOUT_TAGLINE}
          <span className="block text-slate-300">
            {updatedAt == null ? "No plan yet" : `Updated ${when(updatedAt, now, tz)}`}
            {refreshNote && <span className="ml-2 text-amber-300">{refreshNote}</span>}
          </span>
        </>
      }
      actions={
        <ActionForm action={refreshAction} quiet>
          <SubmitButton className={tapBtn.secondary}>
            <RefreshCw className="h-4 w-4" />
            Refresh
          </SubmitButton>
        </ActionForm>
      }
    />
  );
}
