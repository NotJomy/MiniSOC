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
      {/* Filled when live, outline while connecting. */}
      <span
        className={cn(
          "size-2 rounded-full border border-foreground",
          status === "live" && "bg-foreground",
          status === "error" && "border-destructive bg-destructive",
        )}
      />
      {statusLabel[status]}
      <span className="text-muted-foreground">· {summary}</span>
    </p>
  );
}
