"use client";

import * as React from "react";
import { UI_V2_BADGE_COOKIE } from "@/lib/ui-v2";

/**
 * A small fixed "Preview" marker with an Exit button, shown only on a device
 * that turned the preview on at /admin/site/preview.
 *
 * It reads the unsigned marker cookie in the browser, after the page loads,
 * so the page itself stays static and the same for everyone: a customer's
 * HTML never contains the badge. Exit posts to /api/ui-v2/exit, which removes
 * the preview cookies and returns to the current design.
 */
export function PreviewBadge() {
  const [on, setOn] = React.useState(false);

  React.useEffect(() => {
    setOn(document.cookie.split("; ").includes(`${UI_V2_BADGE_COOKIE}=1`));
  }, []);

  if (!on) return null;
  return (
    <div className="fixed bottom-4 left-4 z-40 flex items-center gap-1 rounded-2xl border border-pvs-sun bg-pvs-navy-900 pl-4 pr-1 text-sm">
      <span className="font-semibold text-pvs-sun">Preview</span>
      <form method="post" action="/api/ui-v2/exit">
        <button
          type="submit"
          className="pvs-press inline-flex min-h-12 items-center rounded-2xl px-3 font-semibold text-pvs-text-strong underline underline-offset-4"
        >
          Exit<span className="sr-only"> the preview and go back to the current design</span>
        </button>
      </form>
    </div>
  );
}
