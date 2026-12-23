"use client";

import { useState } from "react";
import { EventsTable } from "@/components/events-table";
import { FilterForm } from "@/components/filter-form";
import {
  FilterInput,
  FilterSelect,
  HistoryStatus,
  InvalidFilters,
  LoadMore,
  RangeSelect,
} from "@/components/history-parts";
import { fetchEventPage } from "@/data/events";
import { useHistory, type FetchPage } from "@/hooks/use-history";
import { eventRowSchema, type EventRow } from "@/lib/events";
import { eventFiltersSchema, historyQuery, parseFilters, type EventFilters } from "@/lib/history";

const { severity, source, outcome } = eventRowSchema.shape;
const options = (values: readonly string[]) => values.map((value) => ({ value, label: value }));

export function EventHistory({ params }: { params: Pick<URLSearchParams, "getAll"> }) {
  const filters = parseFilters(eventFiltersSchema, params);
  const shown = filters ?? eventFiltersSchema.parse({});

  // Keyed by the filters: other filters start a new form and a new history.
  return (
    <section key={historyQuery(shown)}>
      <FilterForm
        path="/events"
        schema={eventFiltersSchema}
        invalidMessage="Enter a complete IPv4 or IPv6 address." // the other fields are lists
      >
        <RangeSelect value={shown.range} />
        <FilterSelect
          name="severity"
          label="Severity"
          value={shown.severity}
          options={options(severity.options)}
        />
        <FilterSelect
          name="source"
          label="Source"
          value={shown.source}
          options={options(source.options)}
        />
        <FilterSelect
          name="outcome"
          label="Outcome"
          value={shown.outcome}
          options={options(outcome.options)}
        />
        <FilterInput name="ip" label="Source IP" value={shown.ip} />
      </FilterForm>
      {filters ? <EventResults filters={filters} /> : <InvalidFilters />}
    </section>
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
