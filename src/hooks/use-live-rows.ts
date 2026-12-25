"use client";

import type { SupabaseClient } from "@supabase/supabase-js";
import { useCallback, useLayoutEffect, useRef, useState } from "react";
import type { ConnectionStatus, InsertHandlers } from "@/data/realtime";
import { ensureSession, getBrowserClient, onUserChange } from "@/data/supabase/browser";
import { mergeRows, withoutStale, type ReadRow } from "@/lib/events";

const FLUSH_MS = 250;
const RETRY_MS = 30_000;

export type LiveStatus = ConnectionStatus | "error";

/** Must be a stable (module-level) object: the subscription restarts when it changes. */
export type LiveSource<T> = {
  fetch: (client: SupabaseClient) => Promise<T[]>;
  subscribe: (
    client: SupabaseClient,
    userId: string,
    handlers: InsertHandlers<T>,
  ) => Promise<() => void>;
  time: (row: T) => string;
  limit: number;
};

/** Recent rows of the current user, kept up to date over Realtime. */
export function useLiveRows<T extends { id: string }>(source: LiveSource<T>) {
  const [rows, setRows] = useState<T[]>([]);
  const [status, setStatus] = useState<LiveStatus>("connecting");

  // When each row was last changed here, by id.
  const changedAt = useRef(new Map<string, number>());

  // Bumped to start again: the user changed or signed out, or the session could not be read.
  const [generation, setGeneration] = useState(0);

  // Next keeps the pages you leave hidden with their state, but without effects: nobody would
  // notice a sign-out. Drop the rows when hidden, so they cannot reappear for another user, and the
  // status, which would claim to be live before there is a new subscription.
  useLayoutEffect(
    () => () => {
      setRows([]);
      setStatus("connecting");
    },
    [],
  );

  // A layout effect, so that hiding the page cancels this in the same step that drops the state: an
  // answer arriving in between would put it back.
  useLayoutEffect(() => {
    let cancelled = false;
    let stopWatching: (() => void) | undefined;
    let unsubscribe: (() => void) | undefined;
    let buffer: ReadRow<T>[] = [];
    let timer: ReturnType<typeof setTimeout> | undefined;
    let retry: ReturnType<typeof setTimeout> | undefined;

    // Batch bursts into one render. The channel closes asynchronously, so rows and status changes
    // may still arrive after this was cancelled.
    const push = (incoming: T[], readAt: number) => {
      if (cancelled) return;
      buffer.push(...incoming.map((row) => ({ row, readAt })));
      timer ??= setTimeout(() => {
        const batch = withoutStale(buffer, changedAt.current);
        buffer = [];
        timer = undefined;
        if (cancelled) return;
        setRows((current) => mergeRows(current, batch, source.time, source.limit));
      }, FLUSH_MS);
    };

    async function start() {
      const userId = await ensureSession();
      if (cancelled) return;
      const client = getBrowserClient();
      stopWatching = onUserChange((id) => {
        if (id === userId || cancelled) return;
        // Stop now, not in the cleanup: nothing of the previous user may be shown any more.
        cancelled = true;
        clearTimeout(timer);
        setRows([]);
        setStatus("connecting");
        setGeneration((n) => n + 1);
      });
      const backfill = () => {
        const readAt = performance.now();
        return source.fetch(client).then(
          (found) => push(found, readAt),
          () => !cancelled && setStatus("error"),
        );
      };

      await backfill();
      if (cancelled) return;
      const stop = await source.subscribe(client, userId, {
        onInsert: (row) => push([row], 0),
        onReady: () => void backfill(),
        onStatus: (next) => !cancelled && setStatus(next),
      });
      if (cancelled) stop();
      else unsubscribe = stop;
    }

    start().catch(() => {
      if (cancelled) return;
      setStatus("error");
      retry = setTimeout(() => setGeneration((n) => n + 1), RETRY_MS);
    });

    return () => {
      cancelled = true;
      clearTimeout(timer);
      clearTimeout(retry);
      unsubscribe?.();
      stopWatching?.();
    };
  }, [generation, source]);

  // Only a row still shown: an answer that arrives after a sign-out must not bring it back.
  const replaceRow = useCallback((row: T) => {
    changedAt.current.set(row.id, performance.now());
    setRows((current) => current.map((r) => (r.id === row.id ? row : r)));
  }, []);

  return { rows, status, replaceRow };
}
