import { z } from "zod";

export const scenarioIds = [
  "normal",
  "brute_force",
  "port_scan",
  "full_attack",
  "distributed",
] as const;

export const simulateRequestSchema = z.strictObject({
  scenario: z.enum(scenarioIds),
});

export type SimulateRequest = z.infer<typeof simulateRequestSchema>;
export type ScenarioId = SimulateRequest["scenario"];
