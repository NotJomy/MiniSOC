import { formatAgo, type AgentStatus, type AgentView } from "@/lib/agents";
import { cn } from "@/lib/utils";

const headings = ["Status", "Name", "Token", "Last seen", "Created"];

/** Filled: working. Outline: not reporting. Colors are kept for severity and errors. */
const statuses: Record<AgentStatus, { label: string; dot: string }> = {
  online: { label: "Online", dot: "border-foreground bg-foreground" },
  stale: { label: "Stale", dot: "border-foreground" },
  never_seen: { label: "Never seen", dot: "border-dashed border-muted-foreground" },
  revoked: { label: "Revoked", dot: "border-destructive bg-destructive" },
};

export function AgentsTable({ agents }: { agents: AgentView[] }) {
  return (
    <div className="overflow-x-auto border">
      <table className="w-full text-left text-sm">
        <thead className="border-b bg-muted">
          <tr>
            {headings.map((heading) => (
              <th key={heading} className="px-3 py-2 font-medium whitespace-nowrap">
                {heading}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {agents.length === 0 ? (
            <tr>
              <td colSpan={headings.length} className="px-3 py-6 text-center text-muted-foreground">
                No agents yet. Create one with the agent-token CLI.
              </td>
            </tr>
          ) : (
            agents.map((agent) => (
              <tr
                key={agent.id}
                className={cn(
                  "border-b last:border-0",
                  agent.status === "revoked" && "text-muted-foreground",
                )}
              >
                <td className="px-3 py-2 whitespace-nowrap">
                  <span className="flex items-center gap-2">
                    <span className={cn("size-2 rounded-full border", statuses[agent.status].dot)} />
                    {statuses[agent.status].label}
                  </span>
                </td>
                <td className="max-w-xs truncate px-3 py-2">{agent.name}</td>
                <td className="px-3 py-2 font-mono">{agent.token_prefix}…</td>
                <td className="px-3 py-2 font-mono whitespace-nowrap">
                  {formatAgo(agent.seen_seconds_ago)}
                </td>
                <td className="px-3 py-2 font-mono whitespace-nowrap">
                  {new Date(agent.created_at).toLocaleDateString()}
                </td>
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}
