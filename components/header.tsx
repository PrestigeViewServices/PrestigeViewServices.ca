"use client";

import Link from "next/link";
import { useState } from "react";
import {
  ChevronDown,
  Menu,
  Phone,
  Snowflake,
  Truck,
  Radio,
} from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from "@/components/ui/dropdown-menu";
import {
  Sheet,
  SheetContent,
  SheetTrigger,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { BrandLockup } from "@/components/brand-lockup";
import { UserRound } from "lucide-react";
import { siteConfig } from "@/lib/site";
import { PORTAL_LOGIN_URL } from "@/lib/content/winter-packages";
import { formatPhone } from "@/lib/utils";

// Top-tier conversion routes, pinned at the top of the mobile sheet AND
// the desktop nav. Deep winter order: snow plans, the live tractor map,
// then the winter work hub (junk removal, cleanouts and other jobs the crew
// takes on between storms). These beat any informational page.
const featuredLinks = [
  {
    href: "/winter-packages",
    label: "Snow Removal",
    icon: Snowflake,
    cls: "text-sky-300 hover:bg-sky-400/10",
    tile: "border-sky-400/30 bg-sky-400/10 hover:bg-sky-400/20",
    tileIcon: "bg-sky-400/20 text-sky-300",
  },
  {
    href: "/live-map",
    label: "Live Map",
    icon: Radio,
    cls: "text-emerald-300 hover:bg-emerald-400/10",
    tile: "border-emerald-400/30 bg-emerald-400/10 hover:bg-emerald-400/20",
    tileIcon: "bg-emerald-400/20 text-emerald-300",
  },
  {
    href: "/winter-work",
    label: "Winter Work",
    icon: Truck,
    // Amber = the warm work light next to the icy snow links.
    cls: "text-amber-300 hover:bg-amber-400/10",
    tile: "border-amber-400/30 bg-amber-400/10 hover:bg-amber-400/20",
    tileIcon: "bg-amber-400/20 text-amber-300",
  },
] as const;

const exploreLinks = [
  { href: "/account", label: "My Account · Prestige Club" },
  { href: "/refer", label: "Refer a Friend" },
  { href: "/services", label: "All Services" },
  { href: "/winter-work", label: "Winter Work · Junk Removal & Cleanouts" },
  { href: "/winter-packages", label: "Residential Snow Plans" },
  { href: "/live-map", label: "Live Tractor Map" },
  { href: "/customer-portal", label: "Customer Portal" },
  { href: PORTAL_LOGIN_URL, label: "Customer Portal Login" },
  { href: "/services/junk-removal", label: "Junk Removal" },
  { href: "/service-areas", label: "Service Areas" },
  { href: "/our-work", label: "Our Work" },
  { href: "/guides", label: "Tips & Guides" },
  { href: "/seasonal-planner", label: "Seasonal Planner" },
  { href: "/meet-sam", label: "Meet Sam" },
  { href: "/faq", label: "FAQ" },
  { href: "/reviews", label: "Reviews" },
  { href: "/careers", label: "Careers" },
  { href: "/support", label: "Customer Support" },
  { href: "/about", label: "About" },
  { href: "/contact", label: "Contact" },
  { href: "/admin", label: "Admin Dashboard" },
];

export function Header() {
  const [open, setOpen] = useState(false);
  const phoneHref = `tel:${formatPhone(siteConfig.phone)}`;

  return (
    <header className="sticky top-0 z-40 w-full border-b border-surface-border/60 bg-background/80 backdrop-blur-md supports-[backdrop-filter]:bg-background/60">
      <div className="season-line" aria-hidden />
      <div className="container-max flex h-16 items-center justify-between gap-4">
        <BrandLockup />

        {/* Desktop nav */}
        <nav className="hidden lg:flex items-center gap-1">
          <Link
            href="/services"
            className="inline-flex items-center gap-1 rounded-full px-3 py-2 text-sm font-medium text-foreground/90 hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring transition-colors xl:px-4"
          >
            Services
          </Link>

          {featuredLinks.map((l) => {
            const Icon = l.icon;
            return (
              <Link
                key={l.href}
                href={l.href}
                className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-3 py-2 text-sm font-semibold transition-colors xl:px-4 ${l.cls}`}
              >
                <Icon className="h-4 w-4" />
                {l.label}
              </Link>
            );
          })}

          <DropdownMenu>
            <DropdownMenuTrigger className="inline-flex items-center gap-1 rounded-full px-3 py-2 xl:px-4 text-sm font-medium text-foreground/90 hover:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring transition-colors">
              Explore
              <ChevronDown className="h-4 w-4 opacity-70" />
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="start"
              collisionPadding={8}
              className="max-h-[var(--radix-dropdown-menu-content-available-height)] overflow-y-auto [color-scheme:dark] [scrollbar-width:thin]"
            >
              {exploreLinks.map((l) => (
                <DropdownMenuItem key={l.href} asChild>
                  <Link href={l.href}>{l.label}</Link>
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        </nav>

        {/* Right actions (desktop) */}
        <div className="hidden lg:flex items-center gap-2">
          <a
            href={phoneHref}
            className="flex items-center gap-1.5 whitespace-nowrap rounded-full px-3 py-2 text-sm font-semibold text-foreground hover:bg-surface"
          >
            <Phone className="h-4 w-4 text-primary" />
            {siteConfig.phoneDisplay}
          </a>
          <Button asChild size="md">
            <Link href="/quote">Free Quote</Link>
          </Button>
          <Button asChild variant="ghost" size="icon" aria-label="My Account" title="My Account">
            <Link href="/account">
              <UserRound className="h-4 w-4" />
            </Link>
          </Button>
        </div>

        {/* Mobile actions */}
        <div className="flex lg:hidden items-center gap-2">
          <Button asChild variant="ghost" size="sm" className="h-11" aria-label="Call us">
            <a href={phoneHref}>
              <Phone className="h-4 w-4" />
            </a>
          </Button>
          <Button asChild size="sm" className="h-11">
            <Link href="/quote">Get Quote</Link>
          </Button>
          <Sheet open={open} onOpenChange={setOpen}>
            <SheetTrigger asChild>
              <Button
                variant="outline"
                size="icon"
                aria-label="Open navigation"
              >
                <Menu className="h-5 w-5" />
              </Button>
            </SheetTrigger>
            {/* The panel is exactly as tall as the visible screen (dvh follows
                mobile browser bars) and only the link list scrolls, so the
                close button stays put and the last link is always reachable. */}
            <SheetContent
              side="right"
              className="flex h-dvh w-[88vw] flex-col gap-0 p-0 sm:max-w-sm"
            >
              <SheetHeader className="shrink-0 border-b border-surface-border">
                <SheetTitle className="sr-only">Navigation</SheetTitle>
                <BrandLockup />
              </SheetHeader>
              <div className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto overscroll-contain p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] [&>*]:shrink-0">
                <p className="px-2 pt-2 text-xs uppercase tracking-wider text-primary">
                  Get a Quote
                </p>
                {featuredLinks.map((l) => {
                  const Icon = l.icon;
                  return (
                    <Link
                      key={l.href}
                      href={l.href}
                      onClick={() => setOpen(false)}
                      className={`flex items-center gap-3 rounded-lg border px-3 py-3 transition-colors ${l.tile}`}
                    >
                      <span
                        className={`grid h-9 w-9 shrink-0 place-items-center rounded-lg ${l.tileIcon}`}
                      >
                        <Icon className="h-4 w-4" />
                      </span>
                      <span className="font-semibold">{l.label}</span>
                    </Link>
                  );
                })}
                <div className="h-px bg-surface-border my-3 mx-2" />
                <p className="px-2 text-xs uppercase tracking-wider text-muted-foreground">
                  Explore
                </p>
                {exploreLinks.map((l) => (
                  <Link
                    key={l.href}
                    href={l.href}
                    onClick={() => setOpen(false)}
                    className="rounded-lg px-3 py-2.5 hover:bg-white/5 transition-colors"
                  >
                    {l.label}
                  </Link>
                ))}
                <div className="h-px bg-surface-border my-2 mx-2" />
                <div className="px-2 py-3 space-y-2">
                  <Button asChild size="lg" className="w-full">
                    <Link href="/quote" onClick={() => setOpen(false)}>
                      Get Quote
                    </Link>
                  </Button>
                  <Button asChild variant="outline" size="lg" className="w-full">
                    <a href={phoneHref}>
                      <Phone className="h-4 w-4" />
                      {siteConfig.phoneDisplay}
                    </a>
                  </Button>
                </div>
                <div className="px-3 py-2">
                  <Button asChild variant="outline" size="sm" className="w-full">
                    <Link href="/account">
                      <UserRound className="h-4 w-4" />
                      My Account · Prestige Club
                    </Link>
                  </Button>
                </div>
              </div>
            </SheetContent>
          </Sheet>
        </div>
      </div>
    </header>
  );
}
