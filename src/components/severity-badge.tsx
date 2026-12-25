import type { Severity } from "@/lib/events";
import { severityColor } from "@/lib/severity";
import { cn } from "@/lib/utils";

/** Critical is filled, so that it stands out in a list; the others carry a mark of their color. */
export function SeverityBadge({ severity }: { severity: Severity }) {
  if (severity === "critical") {
    return (
      <span className="inline-block rounded-[3px] bg-severity-critical px-2 font-bold text-primary-foreground capitalize">
        {severity}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-2 capitalize">
      <span className={cn("size-2.5 rounded-[2px]", severityColor[severity])} />
      {severity}
    </span>
  );
}
