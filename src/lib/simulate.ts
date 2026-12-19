import { z } from "zod";

export const scenarioIds = ["normal", "brute_force", "port_scan"] as const;

export const simulateRequestSchema = z.strictObject({
  scenario: z.enum(scenarioIds),
  count: z.int().min(1).max(20),
});

export type SimulateRequest = z.infer<typeof simulateRequestSchema>;
export type ScenarioId = SimulateRequest["scenario"];
