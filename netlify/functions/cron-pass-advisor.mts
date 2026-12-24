import { runCron } from "../lib/cron.mts";

export default () => runCron("/api/cron/pass-advisor");

export const config = { schedule: "7 * * * *" };
