import type { CSSProperties, ReactNode } from "react";
import type { AttackSummary, Cell } from "@/lib/attack";
import { formatDuration, formatTime, plural } from "@/lib/time";
import { cn } from "@/lib/utils";

type Step = {
  key: "scan" | "logins" | "access";
  title: string;
  /** When the step started. */
  time?: string;
  note: string;
  /** The cells in words. */
  label: string;
  cells: ReactNode[];
  /** Only the newest events were read: this step may have others. */
  truncated?: boolean;
  /** Few cells are drawn tall, in one line; many wrap. */
  dense?: boolean;
};

const fill = {
  scan: "bg-severity-medium",
  logins: "bg-severity-high",
  access: "bg-severity-critical",
};

const cross = (
  <svg viewBox="0 0 18 18" aria-hidden className="size-4 fill-none stroke-current stroke-[2.5]">
    <path strokeLinecap="round" d="M4 4l10 10M14 4L4 14" />
  </svg>
);

const draw = (cells: Cell[]) =>
  cells.map((cell) => (cell.kind === "count" ? cell.count || "" : (cell.port ?? cross)));

const startOf = (cells: Cell[]) =>
  cells.length === 0
    ? undefined
    : formatTime(cells[0].kind === "event" ? cells[0].ts : cells[0].from);

function describe(cells: Cell[], events: string): string {
  if (cells[0]?.kind === "count") {
    return `${events}, in ${cells.length} equal stretches of time: ${cells
      .map((cell) => (cell.kind === "count" ? cell.count : 1))
      .join(", ")}`;
  }
  return events;
}

/** What a cell stands for, when it is not one event; otherwise the threshold of the rule. */
const noteOf = (cells: Cell[], rule: string) =>
  cells[0]?.kind === "count"
    ? `Each cell counts ${formatDuration(cells[0].to - cells[0].from)}. ${rule}`
    : rule;

function toSteps(summary: AttackSummary): Step[] {
  const { ports, failures, portCells, failureCells, signedInAt, user, truncated } = summary;
  const least = truncated ? "at least " : "";
  const steps: Step[] = [];
  if (ports > 0) {
    const list = portCells.flatMap((cell) => (cell.kind === "event" ? [cell.port] : []));
    steps.push({
      key: "scan",
      title: `Scanned ${least}${plural(ports, "port")}`,
      time: startOf(portCells),
      note: noteOf(portCells, "The rule needs 8 ports in a minute"),
      label: describe(portCells, list.length ? `Ports ${list.join(", ")}` : "Denied connections"),
      cells: draw(portCells),
      truncated,
      dense: portCells.length > 18,
    });
  }
  if (failures > 0) {
    steps.push({
      key: "logins",
      title: `Failed ${least}${plural(failures, "login")}`,
      time: startOf(failureCells),
      note: noteOf(failureCells, "The rule needs 5 in 5 minutes"),
      label: describe(failureCells, plural(failures, "failed login")),
      cells: draw(failureCells),
      truncated,
      dense: failureCells.length > 18,
    });
  }
  if (signedInAt) {
    steps.push({
      key: "access",
      title: summary.outcome === "access" ? "Got in" : "Signed in",
      time: formatTime(signedInAt),
      note: "The rule needs 5 failures first",
      label: `Successful login as ${user ?? "an unknown account"}`,
      cells: [
        <bdi key="user" className="block w-full truncate px-2 text-center">
          {user ?? "unknown"}
        </bdi>,
      ],
    });
  }
  return steps;
}

/** The attack from left to right, one cell per event. `fresh` lets the cells land one by one. */
export function AttackStrip({ summary, fresh }: { summary: AttackSummary; fresh: boolean }) {
  return <Steps steps={toSteps(summary)} fresh={fresh} />;
}

const expected: Step[] = [
  {
    key: "scan",
    title: "Port scan",
    note: "One cell per port it knocks on",
    label: "9 ports",
    cells: [21, 22, 23, 25, 80, 110, 139, 143, 443],
  },
  {
    key: "logins",
    title: "Failed logins",
    note: "One cell per wrong password",
    label: "6 failed logins",
    cells: Array(6).fill(cross),
  },
  {
    key: "access",
    title: "Access",
    note: "The password works",
    label: "Successful login as admin",
    cells: ["admin"],
  },
];

/** What the full attack of the demo will look like. */
export function ExpectedAttack() {
  return <Steps steps={expected} outline />;
}

type StepsProps = { steps: Step[]; fresh?: boolean; outline?: boolean };

function Steps({ steps, fresh, outline }: StepsProps) {
  const columns = steps
    .map(({ key, cells }) =>
      key === "access" ? "minmax(8.5rem, 2fr)" : `minmax(0, ${Math.min(18, Math.max(4, cells.length))}fr)`,
    )
    .join(" ");
  // Position of the first cell of each step, for the order in which they land.
  const offsets = steps.map((_, i) => steps.slice(0, i).reduce((n, step) => n + step.cells.length, 0));
  return (
    <ol
      className="grid gap-5 md:grid-cols-(--steps)"
      style={{ "--steps": columns } as CSSProperties}
    >
      {steps.map((step, i) => (
        <li key={step.key} className="min-w-0">
          <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-2">
            <h3 className="font-semibold">{step.title}</h3>
            {step.time ? (
              <span className="font-mono text-sm text-muted-foreground">{step.time}</span>
            ) : null}
          </div>
          {step.cells.length > 0 ? (
            <div
              role="img"
              aria-label={step.label}
              className={cn(
                "grid gap-[3px]",
                step.key === "access"
                  ? "grid-cols-1"
                  : "grid-cols-[repeat(auto-fill,minmax(2.1rem,1fr))] md:grid-cols-[repeat(auto-fit,minmax(2.1rem,1fr))]",
              )}
            >
              {step.cells.map((cell, n) => (
                <span
                  key={n}
                  style={fresh ? { animationDelay: `${(offsets[i] + n) * 60}ms` } : undefined}
                  className={cn(
                    "grid place-items-center overflow-hidden rounded-[3px] font-mono text-sm font-semibold",
                    step.dense ? "h-9" : "h-11 md:h-18",
                    typeof cell === "string" && cell.length > 4 && step.key === "scan" && "text-[0.6875rem]",
                    outline
                      ? "border border-dashed border-input text-muted-foreground"
                      : cell === ""
                        ? "border border-border"
                        : cn("text-primary-foreground", fill[step.key]),
                    fresh &&
                      "animate-in fade-in slide-in-from-top-2 fill-mode-backwards duration-300 motion-reduce:animate-none",
                  )}
                >
                  {cell}
                </span>
              ))}
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">
              {step.truncated
                ? "Too many events to draw this step. The number comes from the alert."
                : "These events were already deleted. The number comes from the alert."}
            </p>
          )}
          <p className="mt-2 text-sm text-muted-foreground">{step.note}</p>
        </li>
      ))}
    </ol>
  );
}
