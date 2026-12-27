import { cn } from "@/lib/utils";

export type ProgressBarProps = {
  /** The real amount done. */
  value: number;
  /** The amount that means finished. Default 100. */
  max?: number;
  /** What is being measured, read out by screen readers. */
  label: string;
  /** Show "3 of 8" style text beside the label. */
  valueText?: string;
  className?: string;
};

/**
 * A bar that shows a real value. It has no "busy" animation: if there is no
 * number to show, do not show a bar.
 */
export function ProgressBar({ value, max = 100, label, valueText, className }: ProgressBarProps) {
  const safeMax = max > 0 ? max : 100;
  const clamped = Math.min(safeMax, Math.max(0, Number.isFinite(value) ? value : 0));
  const percent = (clamped / safeMax) * 100;
  return (
    <div className={cn("w-full", className)}>
      <div className="mb-2 flex items-baseline justify-between gap-3 text-sm">
        <span className="text-pvs-text-body">{label}</span>
        {valueText ? <span className="text-pvs-text-muted">{valueText}</span> : null}
      </div>
      <div
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={safeMax}
        aria-valuenow={clamped}
        aria-valuetext={valueText}
        className="h-2 w-full overflow-hidden rounded-full bg-pvs-navy-700"
      >
        <div
          className="h-full rounded-full bg-pvs-grass transition-[width] duration-pvs-panel ease-pvs-out"
          style={{ width: `${percent}%` }}
        />
      </div>
    </div>
  );
}
