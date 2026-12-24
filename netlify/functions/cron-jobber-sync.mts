import { runCron } from "../lib/cron.mts";

export default () => runCron("/api/cron/jobber-sync");

export const config = { schedule: "0 9 * * *" };
