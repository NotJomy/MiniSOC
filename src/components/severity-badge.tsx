import type { Severity } from "@/lib/events";
import { cn } from "@/lib/utils";

const severityColor: Record<Severity, string> = {
  info: "bg-slate-400",
  low: "bg-sky-500",
  medium: "bg-amber-500",
  high: "bg-orange-600",
  critical: "bg-red-600",
};

export function SeverityBadge({ severity }: { severity: Severity }) {
  return (
    <>
      <span className={cn("mr-2 inline-block size-2", severityColor[severity])} />
      {severity}
    </>
  );
}
