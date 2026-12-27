import { setCrmForTests } from "../../lib/crm/enabled";

/**
 * Import this first in a test of the CRM's own logic. The CRM is switched off
 * on the live site (lib/crm/enabled.ts), but its code is kept so it can come
 * back, so its tests keep running as if it were on. What the site does with it
 * off is tested in crm-off.test.ts and crm-off.db.test.ts.
 */
setCrmForTests(true);
