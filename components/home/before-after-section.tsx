import { BeforeAfterSlider } from "@/components/ui/before-after-slider";
import { SectionHeading } from "@/components/section-heading";

/**
 * Home page before/after showcase. One real PVS job, the same window and
 * siding photographed minutes apart before and after the wash. The before
 * photo was framed wider, so it is cropped to line up with the after.
 *
 * Only add a pair here when both photos show the same spot and neither
 * shows a house number, a plate or anything else that points at a customer.
 */
const WASH_PAIR = {
  beforeSrc: "/images/beforeafter/window-before.jpg",
  afterSrc: "/images/beforeafter/window-after.jpg",
  beforeAlt:
    "A window and the siding around it before a wash, grey film on the boards",
  afterAlt: "The same window and siding after the wash",
  beforeCrop: { x: 0.19, y: 0.205, w: 0.64, h: 0.64 },
};

export function BeforeAfterSection() {
  return (
    <section className="container-max py-20 sm:py-24">
      <SectionHeading
        eyebrow="See the difference"
        title="Real Results, Up Close"
        description="Drag the handle to compare the same spot before and after a PVS visit."
      />

      <div className="mt-10 mx-auto max-w-3xl">
        <BeforeAfterSlider
          beforeSrc={WASH_PAIR.beforeSrc}
          afterSrc={WASH_PAIR.afterSrc}
          beforeAlt={WASH_PAIR.beforeAlt}
          afterAlt={WASH_PAIR.afterAlt}
          beforeCrop={WASH_PAIR.beforeCrop}
          aspectClass="aspect-[4/3]"
        />
        <p className="mt-3 px-1 text-center text-sm font-semibold">
          One window and the siding around it, before and after a wash
        </p>
        <p className="mt-4 text-center text-xs text-muted-foreground">
          Drag the handle, or focus it and use the arrow keys.
        </p>
      </div>
    </section>
  );
}
