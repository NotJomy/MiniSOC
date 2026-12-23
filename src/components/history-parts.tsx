import { Button } from "@/components/ui/button";

const field =
  "h-8 border border-input bg-background px-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50";

const rangeLabels = { "1h": "Last hour", "24h": "Last 24 hours", "7d": "Last 7 days", all: "All" };

export function RangeSelect({ value }: { value: string }) {
  return (
    <label className="flex flex-col gap-1 text-xs text-muted-foreground">
      Range
      <select name="range" defaultValue={value} className={`${field} text-foreground`}>
        {Object.entries(rangeLabels).map(([range, label]) => (
          <option key={range} value={range}>
            {label}
          </option>
        ))}
      </select>
    </label>
  );
}

type FilterSelectProps = {
  name: string;
  label: string;
  value: string | undefined;
  options: readonly { value: string; label: string }[];
};

/** Optional filter: the first option means any value. */
export function FilterSelect({ name, label, value, options }: FilterSelectProps) {
  return (
    <label className="flex flex-col gap-1 text-xs text-muted-foreground">
      {label}
      <select name={name} defaultValue={value ?? ""} className={`${field} text-foreground`}>
        <option value="">Any</option>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  );
}

export function FilterInput({ name, label, value }: Omit<FilterSelectProps, "options">) {
  return (
    <label className="flex flex-col gap-1 text-xs text-muted-foreground">
      {label}
      <input
        name={name}
        defaultValue={value ?? ""}
        maxLength={45}
        autoComplete="off"
        spellCheck={false}
        className={`${field} w-44 font-mono text-foreground`}
      />
    </label>
  );
}

export function InvalidFilters() {
  return (
    <p role="alert" className="text-sm text-destructive">
      The filters in this link are not valid. Choose them again.
    </p>
  );
}

type HistoryStatusProps = {
  status: "loading" | "ready" | "error";
  count: number;
  hasMore: boolean;
  noun: string;
};

export function HistoryStatus({ status, count, hasMore, noun }: HistoryStatusProps) {
  if (status === "error") {
    return (
      <p role="alert" className="mb-3 text-sm text-destructive">
        Could not load the {noun}.
      </p>
    );
  }
  return (
    <p role="status" className="mb-3 text-sm text-muted-foreground">
      {status === "loading"
        ? "Loading…"
        : `${count} ${noun} loaded${hasMore ? ", older ones available" : ""}`}
    </p>
  );
}

type LoadMoreProps = Pick<HistoryStatusProps, "status" | "hasMore"> & { onClick: () => void };

export function LoadMore({ status, hasMore, onClick }: LoadMoreProps) {
  if (!hasMore && status !== "error") return null;
  return (
    <Button variant="outline" className="mt-3" disabled={status === "loading"} onClick={onClick}>
      {status === "error" ? "Try again" : "Load older"}
    </Button>
  );
}
