import { cn } from "@/lib/utils";

/**
 * Eyebrow + heading + description block.
 *
 * The heading is an h2 by default. Pass `as="h1"` for the ONE heading at the
 * top of a page that has no other h1. Only the tag changes; the classes, and
 * so the look, are identical.
 */
export function SectionHeading({
  eyebrow,
  title,
  description,
  align = "center",
  className,
  as: Heading = "h2",
}: {
  eyebrow?: string;
  title: string;
  description?: string;
  align?: "left" | "center";
  className?: string;
  as?: "h1" | "h2";
}) {
  return (
    <div
      className={cn(
        "max-w-2xl",
        align === "center" ? "mx-auto text-center" : "text-left",
        className
      )}
    >
      {eyebrow && (
        <p className="eyebrow mb-3 text-amber-300">{eyebrow}</p>
      )}
      <Heading className="heading-section text-balance">{title}</Heading>
      {description && (
        <p className="mt-4 text-base sm:text-lg text-muted-foreground leading-relaxed text-balance">
          {description}
        </p>
      )}
    </div>
  );
}
