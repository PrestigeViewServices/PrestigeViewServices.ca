import type { Metadata } from "next";
import { Section } from "@/components/ui2";
import { KitGallery } from "./KitGallery";

/**
 * The interaction kit, every piece on one page. Preview devices only: /v2
 * addresses answer 404 without the preview cookie (lib/ui-v2.ts), and this
 * page is never indexed, switch on or off.
 */
export const metadata: Metadata = {
  title: "Building blocks",
  robots: { index: false, follow: false },
};

export default function KitPage() {
  return (
    <Section>
      <h1 className="text-[32px] font-bold leading-tight text-pvs-text-strong">Building blocks</h1>
      <p className="mt-2 max-w-2xl text-pvs-text-muted">
        Every piece the new pages are built from. The My PVS app uses the same pieces with the same timings.
      </p>
      <KitGallery />
    </Section>
  );
}
