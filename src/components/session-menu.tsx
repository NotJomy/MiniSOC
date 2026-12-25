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
      <div className="text-sm text-muted-foreground">
        <p className="font-semibold text-foreground">Demo session</p>
        <p>Simulated data that only you can see.</p>
        <Link
          href="/login"
          className="inline-block py-1 text-foreground underline decoration-input underline-offset-4 hover:decoration-current"
        >
          Sign in
        </Link>
      </div>
    );
  }

  async function leave() {
    await signOut();
    // Full page load: drops private rows still in memory. /events starts a new demo session.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.assign("/events");
  }

  return (
    <div className="flex flex-col items-start gap-2 text-sm text-muted-foreground">
      <span className="max-w-full truncate" title={session.email}>
        {session.email}
      </span>
      <Button variant="outline" size="sm" onClick={leave}>
        Sign out
      </Button>
    </div>
  );
}
