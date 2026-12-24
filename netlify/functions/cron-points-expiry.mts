import { runCron } from "../lib/cron.mts";

export default () => runCron("/api/cron/points-expiry");

export const config = { schedule: "0 13 2 * *" };
