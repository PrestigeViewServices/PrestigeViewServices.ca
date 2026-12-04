# Test checklist: the dashboard inside the PVS Dispatch app

About 10 minutes. Laptop first, then phone. **No data changes.** Nothing is
copied between the two systems: the Dispatch app shows this website's own
admin pages in a frame, so what you see there is always the same data.

## What changed on the website

- The Dispatch app, at `https://app.prestigeviewservices.ca` and nowhere
  else, may show `/admin` pages inside itself. Every other page of the site
  still refuses to be framed by anyone.
- Inside the app the dashboard hides its own side menu (the app's menu is
  there instead). The menu button in the top bar still reaches every page.
- One sign-in: a Dispatch login with the **Admin** access level opens the
  dashboard without a second password. Every other level (manager,
  dispatcher, crew, shop, tablets) gets the normal sign-in screen.

## Before you start

- The DNS record for `app.prestigeviewservices.ca` exists and the address
  opens the Dispatch app.
- This pull request is merged and Vercel shows the deploy as Ready.
- `DISPATCH_SUPABASE_URL` and `DISPATCH_SUPABASE_KEY` are set on the website
  project in Vercel. Without them the hand-over is off and the frame shows
  the sign-in screen.

## Laptop

1. **Open the app at the new address** and sign in with your Dispatch admin
   login. (The first time at a new address it asks you to sign in again.)
2. **CRM > Clients.** The website's Clients page opens inside the app, with
   no password asked. The app's menu marks Clients.
3. **Move around inside.** Open a client, then use the menu button in the
   top bar of the page to go to Quotes. The app's menu follows and marks
   Quotes.
4. **Move from the app menu.** Accounts & Sales > Invoices. The page changes
   inside the frame.
5. **Refresh the browser** on Invoices. It comes back to Invoices, still
   signed in.
6. **Reports** (Logs & Reporting). It opens: the hand-over gives the owner
   level.
7. **Sign out of the app**, then open `prestigeviewservices.ca/admin` in the
   same browser. It asks for the website password: signing out of the app
   ended the session the app started.

## Phone

8. Open the app at the new address, sign in, More > Clients. The page fits
   between the app's header and its bottom bar and nothing scrolls sideways.

## Still working as before

9. **The website on its own.** Open `prestigeviewservices.ca/admin` in a
   normal tab and sign in with your website password. Side menu, sign-out
   and the PVS Dispatch link are all there.
10. **The old app address** (`pvs-command.vercel.app`) still works. There the
    website lines open in a new tab, as they did before.
11. **Crew.** A crew login sees the same plain menu as before, at either
    address, and no website lines.

## Know this

- **Your Dispatch admin password now opens client and invoice data.** Use a
  strong one, and do not give the Admin access level in Dispatch to anyone
  who should not see the whole dashboard. Managers and dispatchers do not
  get it.
- A session started from the app lasts 12 hours and renews itself whenever
  you open the dashboard in the app. A website password sign-in still lasts
  30 days and is never touched by the app.
- In the activity log, changes made this way are signed
  "(your Dispatch username) (PVS Dispatch)".

## To switch it off

Remove `DISPATCH_SUPABASE_URL` or `DISPATCH_SUPABASE_KEY` in Vercel and
redeploy: the hand-over stops and the frame shows the normal sign-in screen.
To remove all of it, revert this one pull request.
