// Fictitious events only. IPs come from ranges that are never routed: documentation (RFC 5737)
// and, where many are needed, benchmarking (RFC 2544).
import type { ScenarioId } from "@/lib/simulate";
import type { NewEvent } from "@/lib/events";

const USERS = ["alice", "bob", "carol", "dave"];
const PORTS = [21, 22, 23, 25, 80, 110, 139, 143, 443, 445, 3306, 3389, 5432, 6379, 8080];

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

const login = (src_ip: string, outcome: "failure" | "success"): Omit<NewEvent, "ts"> => ({
  source: "auth", category: "login", severity: "medium", action: "login_attempt", outcome,
  src_ip, user_name: "admin", host: "web-01",
  message: outcome === "success" ? "Accepted password for admin" : "Failed password for admin",
});

const probe = (src_ip: string, port: number): Omit<NewEvent, "ts"> => ({
  source: "firewall", category: "network", severity: "low", action: "connection", outcome: "deny",
  src_ip, host: "fw-01", message: `Denied connection to port ${port}`,
  metadata: { dst_port: port },
});

const normal = (count: number) =>
  Array.from({ length: count }, (_, i) => normalTraffic[i % normalTraffic.length](i));

/** Failures from one source; the last attempt succeeds: the attacker guessed the password. */
const bruteForce = (src_ip: string, failures: number) => [
  ...Array.from({ length: failures }, () => login(src_ip, "failure")),
  login(src_ip, "success"),
];

/**
 * Different random hosts of 198.18.0.0/15. The range is large on purpose: with a /24, repeating the
 * scenario could add up to five failures from one source, and raise an alert.
 */
function randomSources(count: number): string[] {
  const hosts = new Set<number>();
  while (hosts.size < count) hosts.add(Math.floor(Math.random() * 2 ** 17));
  return [...hosts].map((n) => `198.${18 + (n >> 16)}.${(n >> 8) & 255}.${n & 255}`);
}

// Each scenario attacks from its own address: detection stays silent per source after an alert.
const INTRUDER = "203.0.113.200";

/** At most 20 events each, the batch limit of insert_demo_events. */
const scenarios: Record<ScenarioId, () => Omit<NewEvent, "ts">[]> = {
  normal: () => normal(8),
  brute_force: () => bruteForce("203.0.113.7", 11),
  port_scan: () => PORTS.map((port) => probe("203.0.113.99", port)),
  // One intruder, step by step. Raises one alert per rule.
  full_attack: () => [
    ...normal(3),
    ...PORTS.slice(0, 9).map((port) => probe(INTRUDER, port)),
    ...bruteForce(INTRUDER, 6),
    {
      source: "system", category: "process", severity: "high", action: "user_created",
      outcome: "success", user_name: "admin", host: "web-01",
      message: "New privileged account created: backup2",
    },
  ],
  // Raises no alert on purpose: the rules count per source, and every attempt has its own.
  distributed: () =>
    randomSources(12).map((ip, i, all) => login(ip, i === all.length - 1 ? "success" : "failure")),
};

/** Events of the scenario, one per second, the last one now. */
export function buildScenario(scenario: ScenarioId, now = new Date()): NewEvent[] {
  return scenarios[scenario]().map((event, i, all) => ({
    ...event,
    ts: new Date(now.getTime() - (all.length - 1 - i) * 1000).toISOString(),
  }));
}
