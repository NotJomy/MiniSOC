import { describe, expect, it } from "vitest";
import { scenarioIds, simulateRequestSchema } from "@/lib/simulate";
import { buildScenario } from "@/server/demo/scenarios";

describe("simulateRequestSchema", () => {
  it.each([
    {},
    { scenario: "ransomware" },
    { scenario: "normal", count: 1 },
    { scenario: "normal", owner_id: "x" },
  ])("rejects %o", (input) => {
    expect(simulateRequestSchema.safeParse(input).success).toBe(false);
  });
});

describe("buildScenario", () => {
  it.each(scenarioIds)("%s builds one batch of ordered events with reserved IPs", (scenario) => {
    const events = buildScenario(scenario);
    expect(events.length).toBeGreaterThan(0);
    expect(events.length).toBeLessThanOrEqual(20); // limit of insert_demo_events
    const times = events.map((e) => Date.parse(e.ts));
    expect(times).toEqual([...times].sort((a, b) => a - b));
    expect(events.every((e) => !e.src_ip || /^(198\.1[89]\.\d+|198\.51\.100|203\.0\.113)\./.test(e.src_ip))).toBe(true);
  });

  it("brute force is repeated failures from a single source, then a success", () => {
    const events = buildScenario("brute_force");
    expect(new Set(events.map((e) => e.src_ip)).size).toBe(1);
    expect(events.slice(0, -1).every((e) => e.outcome === "failure")).toBe(true);
    expect(events.at(-1)?.outcome).toBe("success");
  });

  it("a distributed attack never repeats a source", () => {
    const events = buildScenario("distributed");
    expect(new Set(events.map((e) => e.src_ip)).size).toBe(events.length);
    expect(events.at(-1)?.outcome).toBe("success");
  });

  it("repeating a distributed attack stays below the brute-force threshold of every source", () => {
    const failures = new Map<string, number>();
    // The 200-row cap of the demo keeps the last 16 runs at most.
    for (const e of Array.from({ length: 16 }, () => buildScenario("distributed")).flat()) {
      if (e.outcome === "failure") failures.set(e.src_ip!, (failures.get(e.src_ip!) ?? 0) + 1);
    }
    expect(Math.max(...failures.values())).toBeLessThan(5);
  });
});
