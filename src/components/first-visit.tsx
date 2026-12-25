import { ExpectedAttack } from "@/components/attack-strip";
import { scenarios, type Scenario } from "@/components/simulate-menu";
import { Button } from "@/components/ui/button";

type FirstVisitProps = { pending: boolean; onRun: (scenario: Scenario) => void };

/** The demo before anything happened: what this is and what to press. */
export function FirstVisit({ pending, onRun }: FirstVisitProps) {
  const [full, ...others] = scenarios;
  return (
    <div className="grid gap-9">
      <header className="grid justify-items-start gap-4">
        <h1 className="text-3xl leading-tight font-bold tracking-tight text-balance md:text-4xl">
          Attack a server and watch it get caught
        </h1>
        <p className="max-w-[62ch] text-lg text-muted-foreground">
          MiniSOC collects security events, checks them against its rules and raises alerts as they
          happen. The attack is simulated; the rules, the alerts and the storage are real.
        </p>
        <Button className="h-12 px-6 text-lg font-semibold" disabled={pending} onClick={() => onRun(full)}>
          {pending ? "Running…" : "Run the full attack"}
        </Button>
      </header>
      <section aria-labelledby="expected">
        <h2 id="expected" className="mb-3.5 text-lg font-semibold">
          What you will see: 3 alerts, one for each step
        </h2>
        <ExpectedAttack />
      </section>
      <section aria-labelledby="others">
        <h2 id="others" className="mb-3 text-lg font-semibold">
          Or try one thing at a time
        </h2>
        <ul className="grid gap-x-10 md:grid-cols-2">
          {others.map((scenario) => (
            <li key={scenario.id} className="flex items-center justify-between gap-5 border-t py-3">
              <div>
                <p className="font-semibold">{scenario.label}</p>
                <p className="text-sm text-muted-foreground">{scenario.description}</p>
              </div>
              <Button
                variant="outline"
                className="max-md:h-11"
                disabled={pending}
                onClick={() => onRun(scenario)}
                aria-label={`Run: ${scenario.label}`}
              >
                Run
              </Button>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
