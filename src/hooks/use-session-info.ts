"use client";

import { useEffect, useState } from "react";
import { watchSession } from "@/data/auth";
import type { SessionInfo } from "@/lib/login";

/** Undefined until the session has been read from the browser. Never creates a session. */
export function useSessionInfo(): SessionInfo | undefined {
  const [session, setSession] = useState<SessionInfo>();
  useEffect(() => watchSession(setSession), []);
  return session;
}
