"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { DISPATCH_APP_ORIGIN } from "@/lib/dispatch-embed";

/**
 * Marks the page as "shown inside the PVS Dispatch app" before anything is
 * painted, so the side menu never flashes. It runs as the page is read, ahead
 * of React, and only sets one attribute: styles written `embedded:...` key
 * off it. Opened normally (not in a frame) it does nothing.
 */
export function EmbeddedFlag() {
  return (
    <script
      dangerouslySetInnerHTML={{
        __html:
          "try{if(window.self!==window.top)document.documentElement.setAttribute('data-embedded','1')}catch(e){document.documentElement.setAttribute('data-embedded','1')}",
      }}
    />
  );
}

/**
 * Tells the Dispatch app which dashboard page is open, so its own menu can
 * highlight the right line and a refresh comes back to the same page, and
 * whether a sign-in is needed, so the app can hand its session over again.
 * The message is addressed to the Dispatch app's address only; the browser
 * drops it for anyone else. It carries a page path and nothing more.
 */
export function EmbeddedBridge({ signedIn }: { signedIn: boolean }) {
  const pathname = usePathname();
  useEffect(() => {
    if (window.parent === window) return;
    window.parent.postMessage(
      { source: "pvs-admin", path: pathname ?? "/admin", signedIn },
      DISPATCH_APP_ORIGIN
    );
  }, [pathname, signedIn]);
  return null;
}
