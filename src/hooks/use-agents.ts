"use client";

import { useLayoutEffect, useState } from "react";
import { AGENTS_POLL_MS, agentsResponseSchema, type AgentView } from "@/lib/agents";

export type AgentsState = {
  /** Undefined until the first answer. */
  agents: AgentView[] | undefined;
  /** The last request failed: `agents` may be out of date. */
  failed: boolean;
};

async function load(signal: AbortSignal): Promise<AgentView[]> {
  const response = await fetch("/api/agents", { cache: "no-store", signal });
  if (!response.ok) throw new Error("Could not load agents");
  return agentsResponseSchema.parse(await response.json()).agents;
}

/** Polls the agents of the signed-in user. Hidden tabs do not poll; they refresh when shown. */
export function useAgents(): AgentsState {
  const [state, setState] = useState<AgentsState>({ agents: undefined, failed: false });

  // Next keeps the pages you leave hidden with their state, but without effects: nobody would
  // notice a sign-out. Drop the agents when hidden, so they cannot reappear for another user.
  useLayoutEffect(() => () => setState({ agents: undefined, failed: false }), []);

  // A layout effect, so that hiding the page cancels this in the same step that drops the state: an
  // answer arriving in between would put it back.
  useLayoutEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let loading = false;

    async function refresh() {
      clearTimeout(timer);
      if (loading || document.hidden) return;
      loading = true;
      try {
        const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(AGENTS_POLL_MS)]);
        const agents = await load(signal);
        if (!controller.signal.aborted) setState({ agents, failed: false });
      } catch {
        if (!controller.signal.aborted) setState((s) => ({ ...s, failed: true }));
      }
      loading = false;
      if (!controller.signal.aborted) timer = setTimeout(refresh, AGENTS_POLL_MS);
    }

    void refresh();
    document.addEventListener("visibilitychange", refresh);
    return () => {
      controller.abort();
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);

  return state;
}
