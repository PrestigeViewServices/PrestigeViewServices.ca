import { redirect } from "next/navigation";
import { getCrewSession, isCrewAuthConfigured } from "@/lib/crew-app";
import { isDbReady } from "@/lib/db";
import { DEFAULT_CONFIG } from "@/lib/pass-advisor/defaults";
import { getConfig } from "@/lib/pass-advisor/server/store";
import { DispatchView } from "@/components/crew/dispatch-view";

export const dynamic = "force-dynamic";

/**
 * /crew/dispatch: the approved Snow Event Dispatch, read only, for a
 * signed-in crew member. Anyone not signed in is sent to /crew, which shows
 * the PIN screen. The page itself holds nothing private: the sheet comes
 * from /api/crew/dispatch, which checks the sign-in again on every request.
 */
export default async function CrewDispatchPage() {
  if (!isDbReady() || !isCrewAuthConfigured()) redirect("/crew");
  const session = await getCrewSession();
  if (!session) redirect("/crew");

  // Times on the sheet are shown in the business timezone from the settings.
  let timezone = DEFAULT_CONFIG.timezone;
  try {
    timezone = (await getConfig()).timezone || timezone;
  } catch {
    // Settings could not be read: the starting value is used.
  }

  return <DispatchView timezone={timezone} />;
}
