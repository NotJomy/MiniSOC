"use client";

import type { SupabaseClient } from "@supabase/supabase-js";
import { useEffect, useState } from "react";
import type { ConnectionStatus, InsertHandlers } from "@/data/realtime";
import { ensureSession, getBrowserClient, onUserChange } from "@/data/supabase/browser";
import { mergeRows } from "@/lib/events";

const FLUSH_MS = 250;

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

  // Bumped when the user changes, to resubscribe with the new owner id.
  const [generation, setGeneration] = useState(0);

  useEffect(() => {
    let cancelled = false;
    let stopWatching: (() => void) | undefined;
    let unsubscribe: (() => void) | undefined;
    let buffer: T[] = [];
    let timer: ReturnType<typeof setTimeout> | undefined;

    // Batch bursts into one render.
    const push = (incoming: T[]) => {
      buffer.push(...incoming);
      timer ??= setTimeout(() => {
        const batch = buffer;
        buffer = [];
        timer = undefined;
        setRows((current) => mergeRows(current, batch, source.time, source.limit));
      }, FLUSH_MS);
    };

    async function start() {
      const userId = await ensureSession();
      if (cancelled) return;
      const client = getBrowserClient();
      stopWatching = onUserChange((id) => {
        if (id === userId) return;
        setRows([]);
        setStatus("connecting");
        setGeneration((n) => n + 1);
      });
      const backfill = () =>
        source.fetch(client).then(
          (fetched) => !cancelled && push(fetched),
          () => !cancelled && setStatus("error"),
        );

      await backfill();
      if (cancelled) return;
      const stop = await source.subscribe(client, userId, {
        onInsert: (row) => push([row]),
        onReady: () => void backfill(),
        onStatus: setStatus,
      });
      if (cancelled) stop();
      else unsubscribe = stop;
    }

    start().catch(() => !cancelled && setStatus("error"));

    return () => {
      cancelled = true;
      clearTimeout(timer);
      unsubscribe?.();
      stopWatching?.();
    };
  }, [generation, source]);

  return { rows, status };
}
