import { Button } from "@/components/ui/button";

const field =
  "h-11 rounded-lg border border-input bg-background px-2 text-base max-sm:w-full md:h-9 md:text-[0.9375rem]";

const rangeLabels = { "1h": "Last hour", "24h": "Last 24 hours", "7d": "Last 7 days", all: "All" };

export function RangeSelect({ value }: { value: string }) {
  return (
    <label className="flex min-w-0 flex-col gap-1 text-sm text-muted-foreground">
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
    <label className="flex min-w-0 flex-col gap-1 text-sm text-muted-foreground">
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
    <label className="flex min-w-0 flex-col gap-1 max-sm:col-span-2 text-sm text-muted-foreground">
      {label}
      <input
        name={name}
        defaultValue={value ?? ""}
        maxLength={45}
        autoComplete="off"
        spellCheck={false}
        className={`${field} font-mono text-foreground sm:w-44`}
      />
    </label>
  );
}

export function InvalidFilters() {
  return (
    <p role="alert" className="text-destructive">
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
      <p role="alert" className="mb-4 text-destructive">
        Could not load the {noun}.
      </p>
    );
  }
  return (
    <p role="status" className="mb-4 text-muted-foreground">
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
    <Button variant="outline" size="lg" className="mt-4 max-md:h-11" disabled={status === "loading"} onClick={onClick}>
      {status === "error" ? "Try again" : "Load older"}
    </Button>
  );
}
