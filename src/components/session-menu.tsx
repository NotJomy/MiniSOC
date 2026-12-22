"use client";

import Link from "next/link";
import { Button } from "@/components/ui/button";
import { signOut } from "@/data/auth";
import { useSessionInfo } from "@/hooks/use-session-info";

export function SessionMenu() {
  const session = useSessionInfo();
  if (!session) return null;

  if (session.mode === "demo") {
    return (
      <p className="px-3 text-xs text-muted-foreground">
        Demo mode ·{" "}
        <Link href="/login" className="underline underline-offset-4 hover:text-foreground">
          Sign in
        </Link>
      </p>
    );
  }

  async function leave() {
    await signOut();
    // Full page load: drops private rows still in memory. /events starts a new demo session.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.assign("/events");
  }

  return (
    <div className="flex flex-col items-start gap-2 px-3 text-xs text-muted-foreground">
      <span className="max-w-full truncate" title={session.email}>
        {session.email}
      </span>
      <Button variant="outline" size="xs" onClick={leave}>
        Sign out
      </Button>
    </div>
  );
}
