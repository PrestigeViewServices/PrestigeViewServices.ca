"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Bell,
  BellRing,
  MessagesSquare,
  FileEdit,
  Gift,
  LayoutDashboard,
  LineChart,
  Briefcase,
  LifeBuoy,
  Settings,
  Image as ImageIcon,
  MessageSquareQuote,
  Snowflake,
  KanbanSquare,
  Contact,
  Truck,
  Inbox,
  BarChart3,
  Award,
  MessageCircle,
  BadgeCheck,
  SlidersHorizontal,
  PartyPopper,
  TrendingUp,
  UserCog,
  UserPlus,
  Upload,
  ClipboardList,
  CalendarDays,
  Radio,
  Trophy,
  Camera,
  Sparkles,
  AlertTriangle,
  Users,
  CloudSnow,
  BookUser,
  Building2,
  Wrench,
  FileSignature,
  Tags,
  Send,
  Hammer,
  ListTodo,
  Route,
  Receipt,
  Banknote,
  CreditCard,
  ChevronDown,
  CircleDollarSign,
  Globe,
  ExternalLink,
  Tractor,
  Radar,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { crmOn, isCrmPath } from "@/lib/crm/enabled";
import { DISPATCH_APP_ORIGIN } from "@/lib/dispatch-embed";
import { SCOUT_NAME } from "@/lib/pass-advisor/brand";

export type NavItem = {
  href: string;
  label: string;
  icon: typeof LayoutDashboard;
  /** Show the unread-notifications badge on this item. */
  badge?: boolean;
  /**
   * An older tool the CRM replaces. It stays in the menu, marked "old", until
   * Jobs is run from the CRM; then it leaves the menu. The page itself is
   * never removed and still opens from its address. With the CRM switched off
   * nothing replaces it, so it is a normal page again and the mark is dropped.
   */
  old?: boolean;
  /** A link out of the website admin (PVS Dispatch). Opens in a new tab with that app's own sign-in. */
  external?: boolean;
};

export type NavGroup = { id: string; title: string; icon: typeof LayoutDashboard; items: NavItem[] };

/**
 * PVS Dispatch: the crew, equipment and snow operations app. A separate app
 * with its own sign-in, at the company's own address. That is also the one
 * address where it can show these pages inside itself, so the link and the
 * frame permission share one setting.
 */
export const DISPATCH_URL = DISPATCH_APP_ORIGIN;

/** Always on show at the top of the menu, outside the categories. */
const pinned: NavItem[] = [
  { href: "/admin", label: "Command Center", icon: LayoutDashboard },
  { href: "/admin/notifications", label: "Notifications", icon: Bell, badge: true },
  // The crew and equipment side runs in PVS Dispatch. Its menu links back here the same way.
  { href: DISPATCH_URL, label: "PVS Dispatch", icon: Tractor, external: true },
];

/**
 * Both dashboard passwords unlock everything, so there is no per-role
 * filtering. The menu is a short list of categories with their pages
 * underneath. Only the category you are in is open, so the list stays
 * short; tap a category to open or close it, and the choice is remembered
 * on that device.
 */
const everyGroup: NavGroup[] = [
  {
    id: "crm",
    title: "CRM",
    icon: Building2,
    items: [
      { href: "/admin/crm", label: "CRM Home", icon: Building2 },
      { href: "/admin/crm/clients", label: "Clients", icon: BookUser },
      { href: "/admin/crm/inbox", label: "Inbox", icon: MessagesSquare },
      { href: "/admin/crm/tasks", label: "Tasks", icon: ListTodo },
      { href: "/admin/crm/requests", label: "Requests", icon: Inbox },
      { href: "/admin/crm/quotes", label: "Quotes", icon: FileSignature },
      { href: "/admin/crm/catalog", label: "Price List", icon: Tags },
    ],
  },
  {
    id: "operations",
    title: "Operations",
    icon: Truck,
    items: [
      { href: "/admin/pass-advisor", label: SCOUT_NAME, icon: Radar },
      // The job schedule now lives in the PVS Dispatch app (Schedule and To-do). /admin/crm/schedule still opens, for old links.
      { href: "/admin/crm/jobs", label: "Jobs", icon: Hammer },
      { href: "/admin/crm/routes", label: "Routes", icon: Route },
      { href: "/admin/game-plan", label: "Crew Game Plan", icon: ClipboardList },
      { href: "/admin/game-plan/week", label: "Crew Week", icon: CalendarDays },
      { href: "/admin/game-plan/live", label: "Live Board", icon: Radio },
      { href: "/admin/game-plan/photos", label: "Job Photos", icon: Camera },
      { href: "/admin/game-plan/issues", label: "Issues", icon: AlertTriangle },
      { href: "/admin/site/snow-status", label: "Snow Status", icon: CloudSnow },
      { href: "/admin/dispatch", label: "Crew Dispatch", icon: Truck, old: true },
    ],
  },
  {
    id: "sales",
    title: "Accounts & Sales",
    icon: CircleDollarSign,
    items: [
      { href: "/admin/leads", label: "Leads Inbox", icon: Inbox },
      { href: "/admin/leads/new", label: "New Lead", icon: UserPlus },
      { href: "/admin/leads/import", label: "Import Leads", icon: Upload },
      { href: "/admin/game-plan/leads", label: "Field Leads", icon: Sparkles },
      { href: "/admin/winter-reservations", label: "Winter Reservations", icon: Snowflake },
      { href: "/admin/crm/invoices", label: "Invoices", icon: Receipt },
      { href: "/admin/crm/payments", label: "Payments", icon: Banknote },
      { href: "/admin/pipeline", label: "Job Pipeline", icon: KanbanSquare, old: true },
      { href: "/admin/accounts", label: "Accounts", icon: Contact, old: true },
    ],
  },
  {
    id: "reporting",
    title: "Logs & Reporting",
    icon: LineChart,
    items: [
      { href: "/admin/crm/reports", label: "Reports", icon: LineChart },
      { href: "/admin/crm/outbox", label: "Message Outbox", icon: Send },
      { href: "/admin/traffic", label: "Website Traffic", icon: BarChart3 },
      { href: "/admin/club/metrics", label: "Club Metrics", icon: BarChart3 },
    ],
  },
  {
    id: "management",
    title: "Management",
    icon: UserCog,
    items: [
      { href: "/admin/game-plan/team", label: "Crew Team", icon: Users },
      { href: "/admin/game-plan/points", label: "Crew Points", icon: Trophy },
      { href: "/admin/applications", label: "Job Applications", icon: Briefcase },
      { href: "/admin/support", label: "Support Requests", icon: LifeBuoy },
      { href: "/admin/crm/messages", label: "Reminders & Wording", icon: BellRing },
      { href: "/admin/crm/billing", label: "Billing Setup", icon: CreditCard },
      { href: "/admin/crm/settings", label: "CRM Settings", icon: Wrench },
      { href: "/admin/account", label: "Sign-ins", icon: UserCog },
    ],
  },
  {
    id: "club",
    title: "Prestige Club",
    icon: Award,
    items: [
      { href: "/admin/club", label: "Members", icon: Award },
      { href: "/admin/club/approvals", label: "Approvals", icon: BadgeCheck },
      { href: "/admin/club/referrals", label: "Referrals", icon: Gift },
      { href: "/admin/club/giveaways", label: "Giveaways", icon: PartyPopper },
      { href: "/admin/club/tickets", label: "Club Requests", icon: MessageCircle },
      { href: "/admin/club/settings", label: "Program Settings", icon: SlidersHorizontal },
    ],
  },
  {
    id: "website",
    title: "Website & Marketing",
    icon: Globe,
    items: [
      { href: "/admin/marketing", label: "Marketing & SEO", icon: TrendingUp },
      { href: "/admin/site/content", label: "Page Content", icon: FileEdit },
      { href: "/admin/site/photos", label: "Photos", icon: ImageIcon },
      { href: "/admin/reviews", label: "Reviews", icon: MessageSquareQuote },
      { href: "/admin/site", label: "Site Settings", icon: Settings },
    ],
  },
];

/**
 * The menu with the CRM on or off (lib/crm/enabled.ts). Off: no CRM page
 * anywhere, no category left empty, and the older tools are plain pages again.
 */
export function menuGroups(crm: boolean): NavGroup[] {
  if (crm) return everyGroup;
  return everyGroup
    .map((g) => ({ ...g, items: g.items.filter((i) => !isCrmPath(i.href)).map((i) => ({ ...i, old: undefined })) }))
    .filter((g) => g.items.length > 0);
}

const groups = menuGroups(crmOn());

const everyItem: NavItem[] = [...pinned, ...groups.flatMap((g) => g.items)];

/** Every page in the menu, for checks. */
export const ADMIN_NAV = { pinned, groups };

/**
 * The nav item that owns `pathname`. Longest matching href wins, so
 * /admin/club/tickets lights up "Club Requests" and not also "Members"
 * (/admin/club). Shared with the mobile bar so both agree on "where am I".
 */
export function activeAdminItem(pathname: string): NavItem | undefined {
  return everyItem
    .filter((i) => !i.external)
    .filter((i) =>
      i.href === "/admin" ? pathname === "/admin" : pathname.startsWith(i.href),
    )
    .sort((a, b) => b.href.length - a.href.length)[0];
}

const groupOf = (href: string | undefined) => (href ? groups.find((g) => g.items.some((i) => i.href === href)) : undefined);

/** Category + item for the current page, for the top-bar breadcrumb. */
export function adminBreadcrumb(pathname: string): {
  group?: string;
  item?: NavItem;
} {
  const item = activeAdminItem(pathname);
  return { group: groupOf(item?.href)?.title, item };
}

const STORE = "pvs-admin-menu";

/**
 * The nav list itself. Rendered in the fixed desktop sidebar and inside the
 * phone drawer, so both stay identical. `hideOld` drops the older tools the
 * CRM has replaced (set once Jobs is run from the CRM).
 */
export function AdminSidebar({ unread = 0, hideOld = false }: { unread?: number; hideOld?: boolean }) {
  const pathname = usePathname() ?? "/admin";
  const activeHref = activeAdminItem(pathname)?.href;
  const activeGroup = groupOf(activeHref)?.id;
  // What the person opened or closed by hand. Until they touch a category, only the one they are in is open.
  const [chosen, setChosen] = useState<Record<string, boolean>>({});

  useEffect(() => {
    try {
      const saved = JSON.parse(window.localStorage.getItem(STORE) ?? "{}");
      if (saved && typeof saved === "object") setChosen(saved as Record<string, boolean>);
    } catch {
      // No saved choice, or storage is blocked: the default is fine.
    }
  }, []);

  // Arriving on a page always shows where you are, even in a category you closed earlier.
  useEffect(() => {
    if (activeGroup) setChosen((c) => (c[activeGroup] === false ? { ...c, [activeGroup]: true } : c));
  }, [activeGroup, pathname]);

  function toggle(id: string, open: boolean) {
    setChosen((c) => {
      const next = { ...c, [id]: !open };
      try {
        window.localStorage.setItem(STORE, JSON.stringify(next));
      } catch {
        // Storage is blocked: the choice lasts until the page is reloaded.
      }
      return next;
    });
  }

  const link = (item: NavItem, inset: boolean) => {
    const active = item.href === activeHref;
    const Icon = item.icon;
    if (item.external) {
      return (
        // Already inside the Dispatch app: no link back out to it.
        <li key={item.href} className="embedded:hidden">
          <a
            href={item.href}
            target="_blank"
            rel="noopener noreferrer"
            className={cn(
              "group relative flex items-center gap-2.5 rounded-sm py-[7px] pr-3 text-[13px] font-medium text-slate-400 transition-colors hover:bg-white/[0.04] hover:text-slate-100",
              inset ? "pl-4" : "pl-3",
            )}
          >
            <Icon className="h-4 w-4 shrink-0 text-slate-500 group-hover:text-slate-300" />
            <span className="flex-1 truncate">{item.label}</span>
            <ExternalLink className="h-3 w-3 shrink-0 text-slate-600" aria-hidden />
            <span className="sr-only">(opens in a new tab)</span>
          </a>
        </li>
      );
    }
    return (
      <li key={item.href}>
        <Link
          href={item.href}
          aria-current={active ? "page" : undefined}
          className={cn(
            "group relative flex items-center gap-2.5 rounded-sm py-[7px] pr-3 text-[13px] font-medium transition-colors",
            inset ? "pl-4" : "pl-3",
            active
              ? "bg-white/[0.07] text-white"
              : "text-slate-400 hover:bg-white/[0.04] hover:text-slate-100",
          )}
        >
          {active && (
            <span className="absolute inset-y-1.5 left-0 w-[3px] rounded-r bg-primary" />
          )}
          <Icon
            className={cn(
              "h-4 w-4 shrink-0",
              active
                ? "text-primary"
                : "text-slate-500 group-hover:text-slate-300",
            )}
          />
          <span className="flex-1 truncate">{item.label}</span>
          {item.old && (
            <span className="rounded-sm border border-white/10 px-1 text-[9.5px] font-semibold uppercase tracking-wide text-slate-500">old</span>
          )}
          {item.badge && unread > 0 && (
            <span className="ml-auto grid h-[18px] min-w-[18px] place-items-center rounded-full bg-primary px-1 text-[10px] font-bold tabular-nums text-white">
              {unread > 99 ? "99+" : unread}
            </span>
          )}
        </Link>
      </li>
    );
  };

  return (
    <nav aria-label="Admin" className="space-y-1">
      <ul className="space-y-px pb-2">{pinned.map((item) => link(item, false))}</ul>
      {groups.map((group) => {
        const items = group.items.filter((i) => !(hideOld && i.old));
        const open = chosen[group.id] ?? group.id === activeGroup;
        const here = group.id === activeGroup;
        const GroupIcon = group.icon;
        return (
          <div key={group.id}>
            <button
              type="button"
              onClick={() => toggle(group.id, open)}
              aria-expanded={open}
              aria-controls={`admin-menu-${group.id}`}
              className={cn(
                "flex w-full items-center gap-2.5 rounded-sm px-3 py-2 text-left text-[13px] font-semibold transition-colors hover:bg-white/[0.04]",
                here ? "text-white" : "text-slate-200",
              )}
            >
              <GroupIcon className={cn("h-4 w-4 shrink-0", here ? "text-primary" : "text-slate-400")} />
              <span className="flex-1 truncate">{group.title}</span>
              {!open && <span className="text-[11px] font-medium tabular-nums text-slate-500">{items.length}</span>}
              <ChevronDown className={cn("h-3.5 w-3.5 shrink-0 text-slate-500 transition-transform", open && "rotate-180")} aria-hidden />
            </button>
            <ul id={`admin-menu-${group.id}`} hidden={!open} className="mb-1.5 ml-[19px] space-y-px border-l border-white/[0.07] pl-1.5">
              {items.map((item) => link(item, true))}
            </ul>
          </div>
        );
      })}
    </nav>
  );
}
