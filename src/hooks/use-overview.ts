"use client";

import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { fetchOverviewAlerts } from "@/data/alerts";
import { fetchAttackEvents, hasEvents } from "@/data/events";
import { fetchOverview } from "@/data/overview";
import { ensureSession, getBrowserClient, onUserChange } from "@/data/supabase/browser";
import type { AlertRow } from "@/lib/alerts";
import {
  groupAttacks,
  keepChanges,
  selectAttack,
  type Attack,
  type AttackEvent,
} from "@/lib/attack";
import { OVERVIEW_POLL_MS, type Overview, type OverviewRange } from "@/lib/overview";

export type OverviewData = {
  userId: string;
  /** When this answer was asked for (epoch, ms). */
  readAt: number;
  range: OverviewRange;
  stats: Overview;
  /** There is nothing at all, in any range. */
  empty: boolean;
  /** The most recent alerts and the open critical ones, whatever the range. */
  alerts: AlertRow[];
  /** The attack to show, with its events. */
  attack: (Attack & { events: AttackEvent[]; truncated: boolean }) | undefined;
};

type OverviewState = {
  /** Last good answer and its range, which may still be the previous one. */
  data: OverviewData | undefined;
  /** Range whose last request failed: `data` may be out of date. */
  failed: OverviewRange | undefined;
};

const initial: OverviewState = { data: undefined, failed: undefined };

/** Polls the aggregates, alerts and main attack of the current user. Hidden tabs do not poll; they refresh when shown. */
export function useOverview(range: OverviewRange) {
  const [state, setState] = useState(initial);
  // Bumped to start again when the user changes or signs out.
  const [generation, setGeneration] = useState(0);
  const refreshRef = useRef<() => Promise<void>>(undefined);
  // When each alert was last changed here, by id.
  const changedAt = useRef(new Map<string, number>());
  // Last answer: another range must not change the attack on screen.
  const lastRef = useRef<OverviewData>(undefined);

  // Next keeps the pages you leave hidden with their state, but without effects: nobody would
  // notice a sign-out. Drop the numbers when hidden, so they cannot reappear for another user.
  useLayoutEffect(
    () => () => {
      lastRef.current = undefined;
      setState(initial);
    },
    [],
  );

  // A layout effect, so that hiding the page cancels this in the same step that drops the state: an
  // answer arriving in between would put it back.
  useLayoutEffect(() => {
    let cancelled = false;
    let loading = false;
    let again = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let stopWatching: (() => void) | undefined;

    async function refresh() {
      clearTimeout(timer);
      if (cancelled || document.hidden) return;
      if (loading) {
        again = true; // the running request may have started before the change
        return;
      }
      loading = true;
      again = false;
      try {
        const userId = await ensureSession();
        if (cancelled) return;
        // Another range keeps the previous numbers on screen, but only for the same user.
        setState((s) => (s.data && s.data.userId !== userId ? initial : s));
        stopWatching ??= onUserChange((id) => {
          if (id === userId || cancelled) return;
          // Stop now, not in the cleanup: nothing of the previous user may be shown any more.
          cancelled = true;
          lastRef.current = undefined;
          setState(initial);
          setGeneration((n) => n + 1);
        });
        const client = getBrowserClient();
        const signal = AbortSignal.timeout(OVERVIEW_POLL_MS);
        const askedAt = Date.now();
        const readAt = performance.now();
        const [stats, alerts] = await Promise.all([
          fetchOverview(client, range, signal),
          fetchOverviewAlerts(client, signal),
        ]);
        const last = lastRef.current?.userId === userId ? lastRef.current : undefined;
        const known = new Set(last?.alerts.map((alert) => alert.id));
        const attack = selectAttack(groupAttacks(alerts), last?.attack, known);
        const empty =
          alerts.length === 0 && stats.totals.events === 0 && !(await hasEvents(client, signal));
        const found = attack && (await fetchAttackEvents(client, attack, signal));
        if (cancelled) return;
        const shown = attack && found && { ...attack, ...found };
        const next = { userId, readAt: askedAt, range, stats, empty, alerts, attack: shown };
        lastRef.current = next;
        setState((s) => ({
          data: withChanges(next, readAt, s.data?.alerts ?? [], changedAt.current),
          failed: undefined,
        }));
      } catch {
        if (!cancelled) setState((s) => ({ ...s, failed: range }));
      }
      loading = false;
      if (cancelled) return;
      if (again) void refresh();
      else timer = setTimeout(refresh, OVERVIEW_POLL_MS);
    }

    refreshRef.current = refresh;
    void refresh();
    document.addEventListener("visibilitychange", refresh);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      stopWatching?.();
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [range, generation]);

  const refresh = useCallback(() => void refreshRef.current?.(), []);

  // Only an alert still shown: an answer that arrives after a sign-out must not bring it back.
  const replaceAlert = useCallback((alert: AlertRow) => {
    const now = performance.now();
    changedAt.current.set(alert.id, now);
    setState((s) =>
      s.data ? { ...s, data: withChanges(s.data, now, [alert], changedAt.current) } : s,
    );
  }, []);

  // Another range has not failed until its own request does.
  return { data: state.data, failed: state.failed === range, refresh, replaceAlert };
}

/** Puts the alerts changed here since `readAt` back in both places where they are shown. */
function withChanges(
  data: OverviewData,
  readAt: number,
  current: readonly AlertRow[],
  changedAt: ReadonlyMap<string, number>,
): OverviewData {
  const keep = (alerts: AlertRow[]) => keepChanges(alerts, readAt, current, changedAt);
  return {
    ...data,
    alerts: keep(data.alerts),
    attack: data.attack && { ...data.attack, alerts: keep(data.attack.alerts) },
  };
}
