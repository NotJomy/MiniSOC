import { Cell, DataTable, Row } from "@/components/data-table";
import { formatAgo, type AgentStatus, type AgentView } from "@/lib/agents";
import { formatDate } from "@/lib/time";
import { cn } from "@/lib/utils";

const headings = ["Status", "Name", "Last seen", "Token", "Created"];

/** Filled: working. Outline: not reporting. Colors are kept for severity and errors. */
const statuses: Record<AgentStatus, { label: string; dot: string }> = {
  online: { label: "Online", dot: "border-foreground bg-foreground" },
  stale: { label: "Stale", dot: "border-foreground" },
  never_seen: { label: "Never seen", dot: "border-dashed border-muted-foreground" },
  revoked: { label: "Revoked", dot: "border-destructive bg-destructive" },
};

export function AgentsTable({ agents }: { agents: AgentView[] }) {
  return (
    <DataTable
      headings={headings}
      empty={agents.length === 0 ? "No agents yet. Create one with: npm run agent-token" : undefined}
    >
      {agents.map((agent) => (
        <Row key={agent.id} className={cn(agent.status === "revoked" && "text-muted-foreground")}>
          <Cell className="whitespace-nowrap">
            <span className="flex items-center gap-2">
              <span className={cn("size-2 rounded-full border", statuses[agent.status].dot)} />
              {statuses[agent.status].label}
            </span>
          </Cell>
          <Cell className="font-semibold wrap-anywhere">{agent.name}</Cell>
          <Cell wide className="whitespace-nowrap">
            <span className="text-muted-foreground tabular:hidden">Last seen </span>
            {formatAgo(agent.seen_seconds_ago)}
          </Cell>
          <Cell className="font-mono text-[0.95em]">{agent.token_prefix}…</Cell>
          <Cell className="whitespace-nowrap">
            <span className="text-muted-foreground tabular:hidden">Created </span>
            {formatDate(agent.created_at)}
          </Cell>
        </Row>
      ))}
    </DataTable>
  );
}
