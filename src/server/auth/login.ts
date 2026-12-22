import { exchangeLoginCode } from "@/data/supabase/server";
import { loginCodeSchema } from "@/lib/login";

export async function completeLogin(code: string | null): Promise<boolean> {
  const parsed = loginCodeSchema.safeParse(code);
  if (!parsed.success) return false;
  try {
    return await exchangeLoginCode(parsed.data);
  } catch (error) {
    console.error("login failed:", error instanceof Error ? error.message : "unknown error");
    return false;
  }
}
