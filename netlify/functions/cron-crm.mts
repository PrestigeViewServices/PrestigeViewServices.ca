import { runCron } from "../lib/cron.mts";

export default () => runCron("/api/cron/crm");

export const config = { schedule: "0 15 * * *" };
