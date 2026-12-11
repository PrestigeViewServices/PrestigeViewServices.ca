import Link from "next/link";
import { Eye } from "lucide-react";
import { count } from "@/components/admin/pass-advisor/today-shared";
import { SCOUT_NAME, SCOUT_PATH } from "@/lib/pass-advisor/brand";

/**
 * Block 2: shown while Scout is still proving itself. In shadow mode it
 * plans and compares only, and nothing reaches the crew app.
 */
export function TodayShadowBanner({ remaining }: { remaining: number }) {
  return (
    <div className="flex gap-2.5 rounded-lg border border-sky-400/30 bg-sky-400/[0.08] px-3 py-2.5 text-[13px] leading-snug text-sky-100">
      <Eye className="mt-0.5 h-4 w-4 shrink-0 text-sky-300" />
      <p>
        <span className="font-semibold">Shadow mode:</span> {SCOUT_NAME} plans, you log what was really done, and nothing is sent to crews.
        {remaining > 0 && ` ${count(remaining, "more event", "more events")} to go.`}{" "}
        <Link href={`${SCOUT_PATH}/events`} className="underline underline-offset-2">
          Open the event log
        </Link>
      </p>
    </div>
  );
}
