import type { SupabaseClient } from "@supabase/supabase-js";
import { overviewSchema, type Overview, type OverviewRange } from "@/lib/overview";

/** Aggregates of the caller's own events and alerts: the function runs under their RLS. */
export async function fetchOverview(
  client: SupabaseClient,
  range: OverviewRange,
  signal?: AbortSignal,
): Promise<Overview> {
  const query = client.rpc("overview_stats", { p_range: range });
  const { data, error } = await (signal ? query.abortSignal(signal) : query);
  if (error) throw new Error("Could not load the overview");
  return overviewSchema.parse(data);
}
