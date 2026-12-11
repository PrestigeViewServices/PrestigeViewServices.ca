import { ScoutTabs } from "@/components/admin/pass-advisor/today-tabs";
import { SCOUT_NAME } from "@/lib/pass-advisor/brand";

export const metadata = { title: SCOUT_NAME };

/**
 * Every Scout page sits under the same row of tabs: Today, Events, Routes,
 * Settings, Scorecard, How it works. Each page checks the sign-in itself.
 */
export default function ScoutLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="space-y-5">
      <ScoutTabs />
      {children}
    </div>
  );
}
