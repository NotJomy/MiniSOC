"use client";

import { Menu } from "@base-ui/react/menu";
import { Button } from "@/components/ui/button";
import type { ScenarioId } from "@/lib/simulate";

export type Scenario = {
  id: ScenarioId;
  label: string;
  description: string;
  /** Explains a run that raised no alert. */
  quiet: string;
  /** What to expect when it is run again soon. */
  repeat?: string;
};

// After an alert, a rule stays silent for its source for one window (docs/DATABASE.md).
const silence =
  "The events were added, but the rules stay silent for a few minutes after an alert from the same address.";

const repeat = " Repeated within a few minutes, it adds events but few or no new alerts.";

export const scenarios: readonly Scenario[] = [
  {
    id: "full_attack",
    label: "Full attack",
    description: "Scan, failed logins, then access. Raises 3 alerts.",
    quiet: silence,
    repeat,
  },
  {
    id: "brute_force",
    label: "Brute-force login",
    description: "Guesses one password until it works. Raises 2 alerts.",
    quiet: silence,
    repeat,
  },
  {
    id: "port_scan",
    label: "Port scan",
    description: "Knocks on 15 ports. Raises 1 alert.",
    quiet: silence,
    repeat,
  },
  {
    id: "distributed",
    label: "Distributed attack",
    description: "Every attempt from a different address. It gets in and raises no alert.",
    quiet:
      "The attacker got in unnoticed: each attempt came from a different address, and the rules count per address.",
  },
  {
    id: "normal",
    label: "Normal traffic",
    description: "Everyday activity. Raises no alert.",
    quiet: "This is everyday activity, so none was expected.",
  },
];

type SimulateMenuProps = { label: string; pending: boolean; onRun: (scenario: Scenario) => void };

export function SimulateMenu({ label, pending, onRun }: SimulateMenuProps) {
  return (
    <Menu.Root>
      <Menu.Trigger disabled={pending} render={<Button variant="outline" size="lg" className="max-md:h-11" />}>
        {pending ? "Running…" : label}
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner align="end" sideOffset={8} className="z-20">
          <Menu.Popup className="max-h-(--available-height) w-96 max-w-[calc(100vw-2rem)] overflow-y-auto rounded-lg border border-input bg-popover p-1.5 shadow-xl shadow-black/40 outline-none">
            {scenarios.map((scenario) => (
              <Menu.Item
                key={scenario.id}
                onClick={() => onRun(scenario)}
                className="cursor-pointer rounded-lg px-3 py-2 outline-none data-highlighted:bg-border"
              >
                <span className="block font-semibold">{scenario.label}</span>
                <span className="block text-sm text-muted-foreground">{scenario.description}</span>
              </Menu.Item>
            ))}
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}
