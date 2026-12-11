import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { getCrewSession } from "@/lib/crew-app";
import { rateLimit, tooMany } from "@/lib/rate-limit";
import { ackDispatch, listAcks, publishedDispatch } from "@/lib/pass-advisor/server/store";
import { sectionsWithoutMoney } from "@/lib/pass-advisor/text";
import type { CrewDispatchPayload, CrewDispatchSection } from "@/components/crew/dispatch-card";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * /api/crew/dispatch: the approved Snow Event Dispatch for the crew app.
 *
 * GET  the published dispatch for the signed-in crew member, or
 *      { dispatch: null } when the office has published nothing.
 * POST { stormId, version } records "I read it" for the signed-in member
 *      and answers with the same shape as GET.
 *
 * What a crew phone is sent: the storm label, the version, when it was
 * approved, the sections (a title and lines each) and when THIS member read
 * it. Never the money section, never the plan behind the sheet, and never
 * who else has or has not read it.
 */

const NO_STORE = { "Cache-Control": "private, no-store" };

function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: NO_STORE });
}

/** Crews do not see the money block. */
function isMoneySection(title: string): boolean {
  return title.trim().toLowerCase().startsWith("money");
}

/**
 * The stored sections cut down to a title and lines of text, without the
 * money: no money block, and no line with a dollar amount in any other
 * section (the same rule as the group chat text).
 */
function crewSections(raw: unknown): CrewDispatchSection[] {
  if (!Array.isArray(raw)) return [];
  const out: CrewDispatchSection[] = [];
  for (const s of raw as unknown[]) {
    if (!s || typeof s !== "object") continue;
    const { title, lines } = s as { title?: unknown; lines?: unknown };
    if (typeof title !== "string" || !Array.isArray(lines)) continue;
    if (isMoneySection(title)) continue;
    out.push({ title, lines: (lines as unknown[]).filter((l): l is string => typeof l === "string") });
  }
  return sectionsWithoutMoney(out);
}

/** What one crew member is allowed to see right now. */
async function payloadFor(memberId: string): Promise<CrewDispatchPayload> {
  const published = await publishedDispatch();
  if (!published) return { dispatch: null };
  const { storm, snapshot } = published;
  // Belt and braces: a shadow storm or one that is not marked published never reaches a crew phone.
  if (!snapshot || storm.shadow || storm.publishedAt === null) return { dispatch: null };
  const acks = await listAcks(storm.id, snapshot.version);
  const mine = acks.find((a) => a.memberId === memberId);
  return {
    dispatch: {
      stormId: storm.id,
      label: storm.label,
      version: snapshot.version,
      approvedAt: snapshot.approvedAt,
      sections: crewSections(snapshot.sections),
      readAt: mine ? mine.at : null,
    },
  };
}

/** GET /api/crew/dispatch. The crew home asks once a minute, so this stays small and read only. */
export async function GET() {
  try {
    const session = await getCrewSession();
    if (!session) return json({ error: "signed-out" }, 401);
    if (!getDb()) return json({ error: "db" }, 503);
    return json(await payloadFor(session.memberId));
  } catch {
    return json({ error: "unavailable" }, 503);
  }
}

/** POST { stormId, version }: "I read it". Who read it comes from the sign-in, never from the request. */
export async function POST(req: Request) {
  try {
    const session = await getCrewSession();
    if (!session) return json({ error: "signed-out" }, 401);
    if (!getDb()) return json({ error: "db" }, 503);

    const limit = await rateLimit("crew-dispatch-ack", session.memberId, 30, 600);
    if (!limit.ok) return tooMany("Too many taps. Wait a few minutes and try again.");

    const body = (await req.json().catch(() => null)) as { stormId?: unknown; version?: unknown } | null;
    const stormId = body && typeof body.stormId === "string" ? body.stormId : "";
    const version = body && typeof body.version === "number" ? body.version : NaN;
    if (stormId.length < 1 || stormId.length > 100 || !Number.isInteger(version) || version < 1 || version > 100_000) {
      return json({ error: "bad request" }, 400);
    }

    // Only the version that is published right now can be confirmed. When the
    // office has moved on, answer with the current one so the phone shows it.
    const current = await payloadFor(session.memberId);
    if (!current.dispatch || current.dispatch.stormId !== stormId || current.dispatch.version !== version) {
      return json({ error: "stale", ...current }, 409);
    }

    if (current.dispatch.readAt === null) {
      await ackDispatch(stormId, version, {
        id: session.memberId,
        name: session.memberName,
        crewName: session.crewName,
      });
    }
    return json(await payloadFor(session.memberId));
  } catch {
    return json({ error: "unavailable" }, 503);
  }
}
