import type { Metadata } from "next";
import { getDb } from "@/lib/db";
import { isCrewAuthConfigured } from "@/lib/crew-app";
import { peekEnrollment } from "@/lib/gameplan/crew-auth";
import { CrewJoin } from "@/components/crew/crew-join";

export const dynamic = "force-dynamic";
// The link is a key: it is never sent on to another site as a referrer.
export const metadata: Metadata = { title: "Set up this phone", referrer: "no-referrer", robots: { index: false, follow: false } };

/** /crew/join?t=<one-time token> — sets a phone up for one person. Opening it uses nothing up. */
export default async function CrewJoinPage(props: { searchParams: Promise<{ t?: string }> }) {
  const { t } = await props.searchParams;
  const token = typeof t === "string" ? t : "";
  const db = getDb();
  const who = db && isCrewAuthConfigured() && token ? await peekEnrollment(db, token) : null;
  return <CrewJoin token={token} firstName={who?.firstName ?? null} />;
}
