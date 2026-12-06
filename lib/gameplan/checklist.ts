import { Prisma, type PrismaClient } from "@prisma/client";

/**
 * Ticking a box on a plan's gear or end-of-day list.
 *
 * The list is one JSON value, so two phones ticking different boxes at the
 * same moment used to overwrite each other (the second save carried the
 * first one's box as it was before). Each tick now runs in a serializable
 * transaction and is retried if another tick got in first, so both land.
 */

type Db = PrismaClient;
export type CheckItem = { label: string; done: boolean; byId?: string | null };
export type ListKind = "gear" | "endOfDay";

function toItems(v: unknown): CheckItem[] {
  if (!Array.isArray(v)) return [];
  const out: CheckItem[] = [];
  for (const x of v) {
    if (x && typeof x === "object" && typeof (x as CheckItem).label === "string") {
      out.push({ label: (x as CheckItem).label, done: !!(x as CheckItem).done, byId: (x as CheckItem).byId ?? null });
    }
  }
  return out;
}

const isConflict = (err: unknown) => err instanceof Prisma.PrismaClientKnownRequestError && (err.code === "P2034" || err.code === "P2028");

export type TickResult = { ok: true } | { ok: false; status: 400 | 404 | 409; error: string };

export async function tickPlanItem(db: Db, who: { crewId: string; memberId: string }, input: { planId: string; kind: ListKind; index: number; done: boolean }): Promise<TickResult> {
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      return await db.$transaction(
        async (tx): Promise<TickResult> => {
          const plan = await tx.gamePlan.findUnique({ where: { id: input.planId }, select: { crewId: true, published: true, gear: true, endOfDay: true } });
          if (!plan || plan.crewId !== who.crewId || !plan.published) return { ok: false, status: 404, error: "not found" };
          const items = toItems(input.kind === "gear" ? plan.gear : plan.endOfDay);
          if (!items[input.index]) return { ok: false, status: 400, error: "That item is gone. Pull to refresh." };
          items[input.index] = { ...items[input.index], done: input.done, byId: input.done ? who.memberId : null };
          await tx.gamePlan.update({ where: { id: input.planId }, data: { [input.kind]: items } });
          return { ok: true };
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable }
      );
    } catch (err) {
      if (!isConflict(err)) throw err;
      await new Promise((r) => setTimeout(r, 15 * (attempt + 1) + Math.floor(Math.random() * 20)));
    }
  }
  return { ok: false, status: 409, error: "Busy. Tap it again." };
}
