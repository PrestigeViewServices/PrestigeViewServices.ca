# Admin menu test checklist: categories

About 5 minutes. Laptop first, then phone. **Only the menu changed.** No page
was moved, renamed or removed, nothing is sent to anyone, and no data changes.

## Before you start

- Merge order: Phase 1, 2, 3, 4, 5, 6, then this one. Vercel shows the deploy
  as Ready. No tables or columns are added.
- Sign in to the admin.

## Laptop

1. **Short menu.** On the Command Center the menu shows Command Center,
   Notifications and seven categories: CRM, Operations, Accounts & Sales,
   Logs & Reporting, Management, Prestige Club, Website & Marketing. Each has
   a number beside it (how many pages are inside). No scrolling is needed.
2. **Open a category.** Click CRM. Its six pages appear underneath. Click
   Clients. The Clients line is highlighted and the top of the page reads
   "PVS > CRM > Clients".
3. **It follows you.** Open Reports from the CRM Home button. Logs &
   Reporting opens by itself with Reports highlighted.
4. **It remembers.** Close CRM by clicking its name, then refresh the page.
   CRM is still closed. Open it again and refresh: still open.
5. **Nothing is missing.** Open each category and check the pages you use
   are there. If something sits in a category you would not look in, tell me
   which one and where you expected it.
6. **Older tools.** Crew Dispatch (Operations), Job Pipeline and Accounts
   (Accounts & Sales) have a small "old" tag. They still work as before.
7. **Leave this for later.** When you switch Jobs to CRM in CRM Settings,
   those three leave the menu. The pages are not deleted: they still open by
   their address, and switching Jobs back to Jobber returns them to the menu.
   Do not flip the switch just to test this.

## Phone

8. **Drawer.** Tap the menu button in the top bar. The drawer shows the same
   pinned pages and categories, with the category of the page you are on
   already open.
9. **Pick a page.** Open Accounts & Sales, tap Invoices. The page opens and
   the drawer closes by itself.
10. **No sideways scroll** on any page you open this way.

## Still working

11. **Crew app.** Open `/crew` on a phone and sign in with a crew PIN. It
    looks and works exactly as before.
12. **Public site.** The home page loads as before and shows no admin menu.

## If something is wrong

Tell me the page and what you saw. To undo, revert this one pull request:
the old flat menu comes back and nothing else is affected.
