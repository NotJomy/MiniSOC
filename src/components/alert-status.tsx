"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { AlertNotFoundError, setAlertAcknowledged } from "@/data/alerts";
import { getBrowserClient } from "@/data/supabase/browser";
import { alertStatus, ruleNames, type AlertRow } from "@/lib/alerts";

type AlertStatusProps = { alert: AlertRow; onChange: (alert: AlertRow) => void };

/** Status of one alert, with the button that changes it. */
export function AlertStatus({ alert, onChange }: AlertStatusProps) {
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<"failed" | "gone">();
  const open = alertStatus(alert) === "open";
  const action = open ? "Acknowledge" : "Reopen";

  async function toggle() {
    setPending(true);
    setFailure(undefined);
    try {
      const acknowledged_at = await setAlertAcknowledged(getBrowserClient(), alert.id, open);
      onChange({ ...alert, acknowledged_at });
    } catch (error) {
      setFailure(error instanceof AlertNotFoundError ? "gone" : "failed");
    } finally {
      setPending(false);
    }
  }

  if (failure === "gone") {
    return (
      <span role="alert" className="text-muted-foreground">
        No longer exists
      </span>
    );
  }

  return (
    <div className="flex items-center gap-3 stacked:justify-between tabular:justify-end">
      <span className={open ? "font-medium" : "text-muted-foreground"}>
        {open ? "Open" : "Acknowledged"}
      </span>
      <Button
        variant="outline"
        size="sm"
        className="stacked:h-11 stacked:px-4"
        disabled={pending}
        onClick={toggle}
        aria-label={`${action}: ${ruleNames[alert.rule_id]}, ${alert.subject}`}
      >
        {action}
      </Button>
      {failure ? (
        <span role="alert" className="text-destructive">
          Could not update
        </span>
      ) : null}
    </div>
  );
}
