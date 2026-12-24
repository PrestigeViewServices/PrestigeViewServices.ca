/**
 * Netlify's stand-in for Vercel's cron: calls one of the site's own
 * /api/cron routes with the shared secret.
 *
 * A scheduled function may run 30 seconds, so this stops waiting after 25.
 * The route is its own function and carries on (Netlify allows it 60).
 * Without CRON_SECRET nothing is called.
 */
export async function runCron(path: string): Promise<Response> {
  const secret = (process.env.CRON_SECRET ?? "").trim();
  const site = process.env.URL;
  if (!secret || !site) {
    console.log(`[cron] ${path} skipped: CRON_SECRET or URL is not set`);
    return new Response("skipped");
  }
  try {
    const res = await fetch(new URL(path, site), {
      headers: { Authorization: `Bearer ${secret}` },
      signal: AbortSignal.timeout(25_000),
    });
    if (res.ok) console.log(`[cron] ${path} ${res.status}`);
    else console.error(`[cron] ${path} failed: ${res.status}`);
  } catch (err) {
    if (err instanceof Error && err.name === "TimeoutError") console.log(`[cron] ${path} still running after 25 s`);
    else console.error(`[cron] ${path} could not be reached`);
  }
  return new Response("done");
}
