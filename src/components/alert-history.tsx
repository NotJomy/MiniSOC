"use client";

import { useState } from "react";
import { AlertsTable } from "@/components/alerts-table";
import { FilterForm } from "@/components/filter-form";
import {
  FilterSelect,
  HistoryStatus,
  InvalidFilters,
  LoadMore,
  RangeSelect,
} from "@/components/history-parts";
import { fetchAlertPage } from "@/data/alerts";
import { useHistory, type FetchPage } from "@/hooks/use-history";
import { alertRowSchema, newestFirst, ruleNames, type AlertRow } from "@/lib/alerts";
import { alertFiltersSchema, historyQuery, parseFilters, type AlertFilters } from "@/lib/history";

const severities = alertRowSchema.shape.severity.options.map((value) => ({ value, label: value }));
const statuses = [
  { value: "open", label: "Open" },
  { value: "acknowledged", label: "Acknowledged" },
];
const rules = Object.entries(ruleNames).map(([value, label]) => ({ value, label }));

export function AlertHistory({ params }: { params: Pick<URLSearchParams, "getAll"> }) {
  const filters = parseFilters(alertFiltersSchema, params);
  const shown = filters ?? alertFiltersSchema.parse({});

  // Keyed by the filters: other filters start a new form and a new history.
  return (
    <section key={historyQuery(shown)}>
      <FilterForm
        path="/alerts"
        schema={alertFiltersSchema}
        invalidMessage="Those filters are not valid."
      >
        <RangeSelect value={shown.range} />
        <FilterSelect
          name="severity"
          label="Severity"
          value={shown.severity}
          options={severities}
        />
        <FilterSelect name="rule" label="Rule" value={shown.rule} options={rules} />
        <FilterSelect name="status" label="Status" value={shown.status} options={statuses} />
      </FilterForm>
      {filters ? <AlertResults filters={filters} /> : <InvalidFilters />}
    </section>
  );
}

function AlertResults({ filters }: { filters: AlertFilters }) {
  const [fetchPage] = useState(() => {
    const fetch: FetchPage<AlertRow> = (client, cursor, nowMs) =>
      fetchAlertPage(client, filters, cursor, nowMs);
    return fetch;
  });
  const { rows, status, hasMore, loadMore, replaceRow } = useHistory(fetchPage);

  return (
    <>
      <HistoryStatus status={status} count={rows.length} hasMore={hasMore} noun="alerts" />
      {rows.length > 0 || status === "ready" ? (
        <AlertsTable
          alerts={newestFirst(rows)}
          onChange={replaceRow}
          withDate
          empty="No alerts match these filters."
        />
      ) : null}
      <LoadMore status={status} hasMore={hasMore} onClick={loadMore} />
    </>
  );
}
