"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { EventsTable } from "@/components/events-table";
import {
  FilterInput,
  FilterSelect,
  HistoryStatus,
  LoadMore,
  RangeSelect,
} from "@/components/history-parts";
import { Button, buttonVariants } from "@/components/ui/button";
import { fetchEventPage } from "@/data/events";
import { useHistory, type FetchPage } from "@/hooks/use-history";
import { eventRowSchema, type EventRow } from "@/lib/events";
import { eventFiltersSchema, historyQuery, parseFilters, type EventFilters } from "@/lib/history";

const { severity, source, outcome } = eventRowSchema.shape;
const options = (values: readonly string[]) => values.map((value) => ({ value, label: value }));

export function EventHistory({ params }: { params: Pick<URLSearchParams, "getAll"> }) {
  const filters = parseFilters(eventFiltersSchema, params);
  const shown = filters ?? eventFiltersSchema.parse({});
  const key = historyQuery(shown);

  // Keyed by the filters: other filters start a new form and a new history.
  return (
    <section key={key}>
      <EventFilterForm filters={shown} />
      {filters ? (
        <EventResults filters={filters} />
      ) : (
        <p role="alert" className="text-sm text-destructive">
          The filters in this link are not valid. Choose them again.
        </p>
      )}
    </section>
  );
}

function EventFilterForm({ filters }: { filters: EventFilters }) {
  const router = useRouter();
  const [invalidIp, setInvalidIp] = useState(false);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = Object.fromEntries(
      [...new FormData(event.currentTarget)]
        .map(([name, value]) => [name, String(value).trim()])
        .filter(([, value]) => value !== ""),
    );
    const parsed = eventFiltersSchema.safeParse(values);
    setInvalidIp(!parsed.success); // the other fields are lists
    if (parsed.success) router.push(`/events?${historyQuery(parsed.data)}`);
  }

  return (
    <form
      onSubmit={submit}
      onReset={() => setInvalidIp(false)}
      className="mb-4 flex flex-wrap items-end gap-3"
    >
      <RangeSelect value={filters.range} />
      <FilterSelect
        name="severity"
        label="Severity"
        value={filters.severity}
        options={options(severity.options)}
      />
      <FilterSelect
        name="source"
        label="Source"
        value={filters.source}
        options={options(source.options)}
      />
      <FilterSelect
        name="outcome"
        label="Outcome"
        value={filters.outcome}
        options={options(outcome.options)}
      />
      <FilterInput name="ip" label="Source IP" value={filters.ip} />
      <Button type="submit">Apply</Button>
      {/* Without applied filters the link leads to the same page: discard what was typed too. */}
      <Link
        href="/events?view=history"
        onClick={(event) => event.currentTarget.closest("form")?.reset()}
        className={buttonVariants({ variant: "ghost" })}
      >
        Clear
      </Link>
      {invalidIp ? (
        <p role="alert" className="w-full text-sm text-destructive">
          Enter a complete IPv4 or IPv6 address.
        </p>
      ) : null}
    </form>
  );
}

function EventResults({ filters }: { filters: EventFilters }) {
  const [fetchPage] = useState(() => {
    const fetch: FetchPage<EventRow> = (client, cursor, nowMs) =>
      fetchEventPage(client, filters, cursor, nowMs);
    return fetch;
  });
  const { rows, status, hasMore, loadMore } = useHistory(fetchPage);

  return (
    <>
      <HistoryStatus status={status} count={rows.length} hasMore={hasMore} noun="events" />
      {rows.length > 0 || status === "ready" ? (
        <EventsTable events={rows} withDate empty="No events match these filters." />
      ) : null}
      <LoadMore status={status} hasMore={hasMore} onClick={loadMore} />
    </>
  );
}
