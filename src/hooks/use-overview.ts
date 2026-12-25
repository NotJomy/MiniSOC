"use client";

import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { fetchOverview } from "@/data/overview";
import { ensureSession, getBrowserClient, onUserChange } from "@/data/supabase/browser";
import { OVERVIEW_POLL_MS, type Overview, type OverviewRange } from "@/lib/overview";

type OverviewState = {
  /** Last good answer and its range, which may still be the previous one. */
  data: { userId: string; range: OverviewRange; stats: Overview } | undefined;
  /** The last request failed: `data` may be out of date. */
  failed: boolean;
};

const initial: OverviewState = { data: undefined, failed: false };

/** Polls the aggregates of the current user. Hidden tabs do not poll; they refresh when shown. */
export function useOverview(range: OverviewRange) {
  const [state, setState] = useState(initial);
  // Bumped to start again when the user changes or signs out.
  const [generation, setGeneration] = useState(0);
  const refreshRef = useRef<() => Promise<void>>(undefined);

  // Next keeps the pages you leave hidden with their state, but without effects: nobody would
  // notice a sign-out. Drop the numbers when hidden, so they cannot reappear for another user.
  useLayoutEffect(() => () => setState(initial), []);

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
          setState(initial);
          setGeneration((n) => n + 1);
        });
        const stats = await fetchOverview(
          getBrowserClient(),
          range,
          AbortSignal.timeout(OVERVIEW_POLL_MS),
        );
        if (!cancelled) setState({ data: { userId, range, stats }, failed: false });
      } catch {
        if (!cancelled) setState((s) => ({ ...s, failed: true }));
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
  return { ...state, refresh };
}
