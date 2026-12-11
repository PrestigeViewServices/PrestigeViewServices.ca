import type {
  ActualLog, Config, EventReview, Measurement, Observation, OfficialForecast, OnCallBooking, Plan, PlanChange,
  Scorecard, Tier, TownId, TownOutlook,
} from "../types";
import type { DispatchSection } from "../text";

/**
 * The shapes the server side of Scout passes around: what is stored for a
 * plan run and for a storm, and what the admin page is handed to draw.
 * Types only. Times are UTC milliseconds, as everywhere in Scout.
 */

/** Why a plan run happened. */
export type RunTrigger = "cron" | "manual" | "view" | "breakdown" | "measured" | "state";

/** What the dispatcher has told Scout about the storm in progress. */
export type StormState = {
  /** Units that are down. Any entry switches the plan to the breakdown route set. */
  down: string[];
  /** Passes marked finished, by PlannedPass.id. */
  donePassIds: string[];
  /** On-call stops booked so far. No names: only the town, the size and when it was booked. */
  onCall: OnCallBooking[];
  /** The roll time each started or done pass was first planned for, by PlannedPass.id, epoch ms. Kept by the run loop so time going by does not move a pass that is already out. */
  pinnedRolls: Record<string, number>;
};

/** The words that go with a plan: written by the rules, or by the AI when it is on and its text passed the number check. */
export type PlanWords = {
  source: "rules" | "ai";
  /** The model that wrote it, when source is "ai". */
  model: string | null;
  explanation: string;
  customer: { town: TownId; tier: Tier; text: string; holdUntil: number | null }[];
};

/** One stored plan run. */
export type RunRecord = {
  id: string;
  createdAt: number;
  trigger: RunTrigger;
  stormId: string | null;
  plan: Plan;
  outlooks: Record<TownId, TownOutlook>;
  /** Against the run before it. */
  change: PlanChange;
  words: PlanWords;
  official: Record<TownId, OfficialForecast | null>;
  observation: Observation | null;
};

/** The approved plan, frozen at the moment of approval. This is the Snow Event Dispatch the crews see. */
export type DispatchSnapshot = {
  /** Goes up by one each time a new plan is approved for the same storm. Crews confirm each version. */
  version: number;
  approvedAt: number;
  approvedBy: string;
  runId: string;
  plan: Plan;
  sections: DispatchSection[];
  /** The copy-for-the-group-chat text. */
  text: string;
};

export type StormRecord = {
  id: string;
  /** "Storm of Tue Jan 12". */
  label: string;
  startAt: number;
  endAt: number;
  status: "open" | "closed";
  /** Shadow mode: Scout plans, the dispatcher logs what was really done, nothing is published to crews. */
  shadow: boolean;
  state: StormState;
  dispatch: DispatchSnapshot | null;
  publishedAt: number | null;
  actual: ActualLog | null;
  review: EventReview | null;
  /** Event cost in cents from the last plan before closing. */
  costCents: number | null;
  closedAt: number | null;
  createdAt: number;
};

export type AckRecord = { memberId: string; memberName: string; crewName: string; at: number };

/** How each weather feed is doing, for the "sources" strip on the page. */
export type FeedHealth = { feed: string; town: TownId | "all"; ok: boolean; fetchedAt: number; ageMinutes: number; error: string | null };

/** Everything the Scout page needs in one read. */
export type ScoutView = {
  config: Config;
  /** Problems with the saved settings, in plain words. Empty when fine. */
  configProblems: string[];
  /** The newest plan run, or null before the first one. */
  run: RunRecord | null;
  /** The run before it, for "what changed". */
  previous: { id: string; createdAt: number } | null;
  /** The storm being worked, if any. */
  storm: StormRecord | null;
  shadow: { shadow: boolean; remaining: number };
  /** Measurements from the last 48 hours, newest first. */
  measurements: (Measurement & { id: string; by: string | null })[];
  /** Who has tapped "I read it" for the published version, and who has not. */
  acks: AckRecord[];
  crewTotal: number;
  feeds: FeedHealth[];
  /** True when the AI key is set. */
  aiOn: boolean;
};

export type SeasonView = {
  scorecard: Scorecard;
  storms: StormRecord[];
};
