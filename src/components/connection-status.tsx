import type { LiveStatus } from "@/hooks/use-live-rows";
import { cn } from "@/lib/utils";

const statusLabel: Record<LiveStatus, string> = {
  connecting: "Connecting…",
  live: "Live",
  reconnecting: "Reconnecting…",
  error: "Unavailable",
};

export function ConnectionStatusLine({ status, summary }: { status: LiveStatus; summary: string }) {
  return (
    <p className="mb-3 flex items-center gap-2 text-sm" role="status">
      <span className={cn("size-2", status === "live" ? "bg-emerald-500" : "bg-amber-500")} />
      {statusLabel[status]}
      <span className="text-muted-foreground">· {summary}</span>
    </p>
  );
}
