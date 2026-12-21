// Fictitious events only. IPs come from the documentation ranges (RFC 5737).
import type { ScenarioId } from "@/lib/simulate";
import type { NewEvent } from "@/lib/events";

const USERS = ["alice", "bob", "carol", "dave"];
const PORTS = [21, 22, 23, 25, 80, 110, 139, 143, 443, 445, 3306, 3389, 5432, 6379, 8080];

type Template = (i: number, count: number) => Omit<NewEvent, "ts">;
type Variant = (i: number) => Omit<NewEvent, "ts">;

const normalTraffic: Variant[] = [
  (i) => ({
    source: "auth", category: "login", severity: "info", action: "login_attempt", outcome: "success",
    src_ip: "198.51.100.10", user_name: USERS[i % USERS.length], host: "web-01",
    message: "Successful login",
  }),
  () => ({
    source: "firewall", category: "network", severity: "info", action: "connection", outcome: "allow",
    src_ip: "198.51.100.23", host: "fw-01", message: "Outbound HTTPS allowed",
  }),
  (i) => ({
    source: "system", category: "process", severity: "low", action: "service_restart", outcome: "success",
    user_name: USERS[i % USERS.length], host: "db-01", message: "Service restarted",
  }),
  // Hostile-looking text on purpose: the dashboard must show it as inert text.
  () => ({
    source: "web", category: "request", severity: "medium", action: "http_request", outcome: "deny",
    src_ip: "203.0.113.66", host: "web-01",
    message: 'Blocked request with payload <img src=x onerror="alert(1)">',
  }),
];

const templates: Record<ScenarioId, Template> = {
  normal: (i) => normalTraffic[i % normalTraffic.length](i),
  // The last attempt succeeds: the attacker guessed the password.
  brute_force: (i, count) => {
    const guessed = i === count - 1;
    return {
      source: "auth", category: "login", severity: "medium", action: "login_attempt",
      outcome: guessed ? "success" : "failure",
      src_ip: "203.0.113.7", user_name: "admin", host: "web-01",
      message: guessed ? "Accepted password for admin" : "Failed password for admin",
    };
  },
  port_scan: (i) => ({
    source: "firewall", category: "network", severity: "low", action: "connection", outcome: "deny",
    src_ip: "203.0.113.99", host: "fw-01",
    message: `Denied connection to port ${PORTS[i % PORTS.length]}`,
    metadata: { dst_port: PORTS[i % PORTS.length] },
  }),
};

export function buildScenario(scenario: ScenarioId, count: number, now = new Date()): NewEvent[] {
  return Array.from({ length: count }, (_, i) => ({
    ...templates[scenario](i, count),
    ts: new Date(now.getTime() - (count - 1 - i) * 1000).toISOString(),
  }));
}
