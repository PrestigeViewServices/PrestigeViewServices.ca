import { runCron } from "../lib/cron.mts";

export default () => runCron("/api/cron/birthday-bonus");

export const config = { schedule: "0 12 1 * *" };
