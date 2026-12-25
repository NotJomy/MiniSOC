import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

type DataTableProps = {
  headings: readonly string[];
  /** Shown instead of rows. */
  empty?: string;
  /** Aligns the last column to the right edge. */
  endLast?: boolean;
  children?: ReactNode;
};

/**
 * A table that turns each row into a block when it has little width, instead of scrolling sideways. The roles are
 * explicit because browsers drop them when `display` changes.
 */
export function DataTable({ headings, empty, endLast, children }: DataTableProps) {
  return (
    <div className="@container overflow-x-auto">
      <table role="table" className="w-full text-left stacked:block">
        <thead role="rowgroup" className="text-sm text-muted-foreground stacked:sr-only">
          <tr role="row" className="border-b">
            {headings.map((heading) => (
              <th
                key={heading}
                role="columnheader"
                scope="col"
                className={cn(
                  "pr-4 pb-2 font-normal whitespace-nowrap last:pr-0",
                  endLast && "last:text-right",
                )}
              >
                {heading}
              </th>
            ))}
          </tr>
        </thead>
        <tbody role="rowgroup" className="stacked:block">
          {empty ? (
            <tr role="row" className="border-b stacked:block">
              <td role="cell" colSpan={headings.length} className="py-8 text-muted-foreground stacked:block">
                {empty}
              </td>
            </tr>
          ) : (
            children
          )}
        </tbody>
      </table>
    </div>
  );
}

export function Row({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <tr
      role="row"
      className={cn(
        "border-b stacked:flex stacked:flex-wrap stacked:items-baseline stacked:gap-x-3 stacked:gap-y-1 stacked:py-3.5",
        className,
      )}
    >
      {children}
    </tr>
  );
}

type CellProps = {
  /** Takes a whole line when stacked. */
  wide?: boolean;
  /** There is nothing to show: a dash in the table, and no line when stacked. */
  blank?: boolean;
  className?: string;
  children?: ReactNode;
};

export function Cell({ wide, blank, className, children }: CellProps) {
  return (
    <td
      role="cell"
      className={cn(
        "tabular:py-2.5 tabular:pr-4 tabular:last:pr-0",
        wide && "stacked:w-full",
        blank && "text-muted-foreground stacked:hidden",
        className,
      )}
    >
      {blank ? "—" : children}
    </td>
  );
}
