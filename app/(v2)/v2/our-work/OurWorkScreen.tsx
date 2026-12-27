"use client";

import { AnimatedList } from "@/components/ui2";
import { OurWorkGallery } from "@/components/photos";

/** The gallery, with the kit's list so tiles fade when the filter changes. */
export function OurWorkScreen() {
  return <OurWorkGallery List={AnimatedList} />;
}
