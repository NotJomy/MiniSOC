import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { getServerEnv } from "@/lib/server-env";

let client: SupabaseClient | undefined;

/**
 * Service-role client: bypasses RLS. Server-only, used by authenticated ingestion paths
 * after the caller (an agent token) has been verified. No session is persisted.
 */
export function getAdminClient(): SupabaseClient {
  const env = getServerEnv();
  client ??= createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return client;
}
