import type { Severity } from "@/lib/events";
import { severityColor } from "@/lib/severity";
import { cn } from "@/lib/utils";

export function SeverityBadge({ severity }: { severity: Severity }) {
  return (
    <>
      <span className={cn("mr-2 inline-block size-2", severityColor[severity])} />
      {severity}
    </>
  );
}
