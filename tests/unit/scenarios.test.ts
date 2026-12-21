import { describe, expect, it } from "vitest";
import { scenarioIds, simulateRequestSchema } from "@/lib/simulate";
import { buildScenario } from "@/server/demo/scenarios";

describe("simulateRequestSchema", () => {
  it.each([
    { scenario: "normal", count: 0 },
    { scenario: "normal", count: 21 },
    { scenario: "normal", count: 1.5 },
    { scenario: "ransomware", count: 1 },
    { scenario: "normal", count: 1, owner_id: "x" },
  ])("rejects %o", (input) => {
    expect(simulateRequestSchema.safeParse(input).success).toBe(false);
  });
});

describe("buildScenario", () => {
  it.each(scenarioIds)("%s builds the requested number of ordered events", (scenario) => {
    const events = buildScenario(scenario, 20);
    expect(events).toHaveLength(20);
    const times = events.map((e) => Date.parse(e.ts));
    expect(times).toEqual([...times].sort((a, b) => a - b));
    expect(events.every((e) => !e.src_ip || /^(198\.51\.100|203\.0\.113)\./.test(e.src_ip))).toBe(true);
  });

  it("brute force is repeated failures from a single source, then a success", () => {
    const events = buildScenario("brute_force", 10);
    expect(new Set(events.map((e) => e.src_ip)).size).toBe(1);
    expect(events.slice(0, -1).every((e) => e.outcome === "failure")).toBe(true);
    expect(events.at(-1)?.outcome).toBe("success");
  });
});
