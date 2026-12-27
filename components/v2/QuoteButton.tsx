import Link from "next/link";
import { Button, type ButtonProps } from "@/components/ui2";

export type QuoteButtonProps = Pick<ButtonProps, "size" | "block" | "className"> & {
  label?: string;
};

/**
 * THE quote button. One per screen: the header carries it on every page.
 * It is only a link to /quote. It creates nothing by itself; the lead is
 * made by the quote page's own form.
 */
export function QuoteButton({ label = "Get a free quote", size = "md", block, className }: QuoteButtonProps) {
  return (
    <Button asChild variant="primary" size={size} block={block} className={className}>
      <Link href="/quote">{label}</Link>
    </Button>
  );
}
