"use client";

import Link from "next/link";
import { AgentsTable } from "@/components/agents-table";
import { useAgents } from "@/hooks/use-agents";
import { useSessionInfo } from "@/hooks/use-session-info";
import { link } from "@/lib/utils";

export function AgentsPanel() {
  const session = useSessionInfo();
  if (!session) return <p className="text-muted-foreground">Loading…</p>;
  if (session.mode === "demo") {
    return (
      <p className="text-muted-foreground">
        The demo uses simulated events and has no agents.{" "}
        <Link href="/login" className={`${link} text-foreground`}>
          Sign in
        </Link>{" "}
        to see yours.
      </p>
    );
  }
  // Keyed by account: another user's rows must never stay on screen.
  return <PrivateAgents key={session.email} />;
}

function PrivateAgents() {
  const { agents, failed } = useAgents();
  const online = agents?.filter((agent) => agent.status === "online").length ?? 0;

  return (
    <section>
      {failed ? (
        <p role="alert" className="mb-3 text-destructive">
          Could not refresh the agents.{agents ? " The status below may be out of date." : ""}
        </p>
      ) : (
        <p role="status" className="mb-3 text-muted-foreground">
          {agents ? `${online} of ${agents.length} online` : "Loading…"}
        </p>
      )}
      {agents ? <AgentsTable agents={agents} /> : null}
    </section>
  );
}
