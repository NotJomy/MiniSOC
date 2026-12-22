import type { NextRequest } from "next/server";
import { refreshSession } from "@/data/supabase/server";

export function proxy(request: NextRequest) {
  return refreshSession(request);
}

export const config = {
  // Agent endpoints use no cookies; the login callback replaces the session itself.
  matcher: ["/((?!_next/static|_next/image|favicon.ico|api/ingest|api/agents/heartbeat|auth/callback).*)"],
};
