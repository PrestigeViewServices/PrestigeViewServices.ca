import { getCrewDevice, getCrewSession, isCrewAuthConfigured } from "@/lib/crew-app";
import { getDb, isDbReady } from "@/lib/db";
import { SETTING_REQUIRE_LINK } from "@/lib/gameplan/crew-auth";
import { CrewLogin } from "@/components/crew/crew-login";
import { CrewHome } from "@/components/crew/crew-home";

export const dynamic = "force-dynamic";

export default async function CrewPage() {
  const db = getDb();
  if (!isDbReady() || !isCrewAuthConfigured() || !db) {
    return (
      <div className="pt-16 text-center">
        <h1 className="text-xl font-bold">Crew app isn&apos;t set up yet</h1>
        <p className="mt-2 text-sm text-slate-400">The office needs to finish setting it up before crews can sign in. Call the office.</p>
      </div>
    );
  }
  const session = await getCrewSession();
  if (session) return <CrewHome />;

  // A phone set up for one person greets them by first name. The name comes
  // from the database each time, so a removed person's phone shows nothing.
  const device = await getCrewDevice();
  const [owner, linkRule] = await Promise.all([
    device
      ? db.crewMember.findFirst({ where: { id: device.memberId, deviceVersion: device.deviceVersion, active: true, pinHash: { not: null }, crew: { active: true } }, select: { name: true } })
      : null,
    db.crewSetting.findUnique({ where: { key: SETTING_REQUIRE_LINK } }),
  ]);
  return <CrewLogin firstName={owner ? owner.name.trim().split(/\s+/)[0] : null} needsLink={linkRule?.value === "1"} />;
}
