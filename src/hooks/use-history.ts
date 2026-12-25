"use client";

import type { SupabaseClient } from "@supabase/supabase-js";
import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { ensureSession, getBrowserClient, onUserChange } from "@/data/supabase/browser";
import type { Cursor, Page } from "@/lib/history";

/** `nowMs` is the moment the history was opened: the same for all its pages. */
export type FetchPage<T> = (
  client: SupabaseClient,
  cursor: Cursor | null,
  nowMs: number,
) => Promise<Page<T>>;

type HistoryState<T> = {
  rows: T[];
  status: "loading" | "ready" | "error";
  hasMore: boolean;
};

const initial = { rows: [], status: "loading", hasMore: false } as const;

/**
 * Rows of the current user, one page at a time. `fetchPage` must be stable; to change the filters,
 * mount the component again with another `key`.
 */
export function useHistory<T extends { id: string }>(fetchPage: FetchPage<T>) {
  const [state, setState] = useState<HistoryState<T>>({ ...initial, rows: [] });
  // Bumped to start again when the user changes or signs out.
  const [generation, setGeneration] = useState(0);
  const loadRef = useRef<() => Promise<void>>(undefined);

  // Next keeps the pages you leave hidden with their state, but without effects: nobody would
  // notice a sign-out. Drop the rows when hidden, so they cannot reappear for another user.
  useLayoutEffect(() => () => setState({ ...initial, rows: [] }), []);

  // A layout effect, so that hiding the page cancels this in the same step that drops the state: an
  // answer arriving in between would put it back.
  useLayoutEffect(() => {
    const nowMs = Date.now();
    let cancelled = false;
    let loading = false;
    let cursor: Cursor | null = null;
    let stopWatching: (() => void) | undefined;

    // Loads the next page. After a failure the cursor has not moved, so calling again retries.
    async function load() {
      if (loading || cancelled) return;
      loading = true;
      try {
        const userId = await ensureSession();
        if (cancelled) return;
        stopWatching ??= onUserChange((id) => {
          if (id === userId || cancelled) return;
          // Stop now, not in the cleanup: nothing of the previous user may be shown any more.
          cancelled = true;
          setState({ ...initial, rows: [] });
          setGeneration((n) => n + 1);
        });
        const page = await fetchPage(getBrowserClient(), cursor, nowMs);
        if (cancelled) return;
        const first = cursor === null;
        cursor = page.next;
        setState((s) => ({
          rows: first ? page.rows : [...s.rows, ...page.rows],
          status: "ready",
          hasMore: page.next !== null,
        }));
      } catch {
        if (!cancelled) setState((s) => ({ ...s, status: "error" }));
      } finally {
        loading = false;
      }
    }

    loadRef.current = load;
    void load();
    return () => {
      cancelled = true;
      stopWatching?.();
    };
  }, [generation, fetchPage]);

  const loadMore = useCallback(() => {
    setState((s) => ({ ...s, status: "loading" }));
    void loadRef.current?.();
  }, []);

  // Only a row still shown: an answer that arrives after a sign-out must not bring it back.
  const replaceRow = useCallback(
    (row: T) =>
      setState((s) => ({ ...s, rows: s.rows.map((r) => (r.id === row.id ? row : r)) })),
    [],
  );

  return { ...state, loadMore, replaceRow };
}
