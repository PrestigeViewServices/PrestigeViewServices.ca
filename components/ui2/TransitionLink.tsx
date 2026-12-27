"use client";

import * as React from "react";
import Link, { type LinkProps } from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { startViewTransition } from "./viewTransition";

/** The longest a transition waits for the next page before letting go. */
const NAVIGATION_TIMEOUT_MS = 1500;

/**
 * Next App Router navigation inside a view transition.
 *
 *   const go = useTransitionRouter();
 *   go("/quote");
 *
 * The old page is held on screen until the new address has rendered (or
 * 1.5 s have passed), then the browser cross-fades. Without view transition
 * support, or with reduced motion, it is a plain router.push.
 */
export function useTransitionRouter(): (href: string) => void {
  const router = useRouter();
  const pathname = usePathname();
  const arrived = React.useRef<(() => void) | null>(null);

  // The address changed, or this component is going away: the new page is in.
  React.useEffect(() => {
    return () => {
      arrived.current?.();
      arrived.current = null;
    };
  }, [pathname]);

  return React.useCallback(
    (href: string) => {
      void startViewTransition(
        () =>
          new Promise<void>((resolve) => {
            const timer = window.setTimeout(resolve, NAVIGATION_TIMEOUT_MS);
            arrived.current = () => {
              window.clearTimeout(timer);
              resolve();
            };
            router.push(href);
          })
      );
    },
    [router]
  );
}

export type TransitionLinkProps = Omit<React.AnchorHTMLAttributes<HTMLAnchorElement>, "href"> &
  LinkProps & { href: string };

/**
 * A next/link that navigates inside a view transition. It stays a real link:
 * open in a new tab, middle click and keyboard all behave as usual.
 */
export const TransitionLink = React.forwardRef<HTMLAnchorElement, TransitionLinkProps>(
  ({ href, onClick, target, ...props }, ref) => {
    const go = useTransitionRouter();
    return (
      <Link
        ref={ref}
        href={href}
        target={target}
        onClick={(e) => {
          onClick?.(e);
          if (
            e.defaultPrevented ||
            e.button !== 0 ||
            e.metaKey ||
            e.ctrlKey ||
            e.shiftKey ||
            e.altKey ||
            (target && target !== "_self")
          ) {
            return;
          }
          e.preventDefault();
          go(href);
        }}
        {...props}
      />
    );
  }
);
TransitionLink.displayName = "TransitionLink";
