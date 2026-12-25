# MiniSOC

[![CI](https://github.com/NotJomy/MiniSOC/actions/workflows/ci.yml/badge.svg)](https://github.com/NotJomy/MiniSOC/actions/workflows/ci.yml)

A small, real-time security monitoring platform. Agents send log events over HTTPS, deterministic rules turn them into alerts, and a dashboard shows both as they happen.

**[Open the live demo](https://minisoc.vercel.app)**. No account needed: you attack a simulated server and watch it get caught.

[![Overview after a full attack: 203.0.113.200 scanned 9 ports, failed 6 logins and got in as admin, with 3 open alerts](docs/images/overview.png)](https://minisoc.vercel.app)

## Try it in a minute
1. Press **Run the full attack**. A port scan, a brute-force login and an access raise three alerts.
2. **Acknowledge** one of them, or follow its link to the history.
3. Run the **Distributed attack**. It gets in and raises no alert, because each attempt comes from a different address and the rules count per address. The demo shows this limit instead of hiding it.

The attacks are simulated. The rules, the storage and the live updates are the same ones that serve real agents. Each visitor gets a private session that nobody else can see.

## How it works
```mermaid
flowchart LR
  agent["Python agent<br/>(sshd log)"] -- "HTTPS + token" --> api
  visitor["Demo visitor"] -- "attack to simulate" --> api
  subgraph vercel [Vercel]
    api["Next.js route handlers<br/>validation, rate limits"]
  end
  subgraph supabase [Supabase]
    db[("Postgres<br/>events, rules, alerts")] --> rt["Realtime"]
  end
  api -- "store and detect in<br/>one transaction" --> db
  rt -- "WebSocket,<br/>own rows only" --> ui["Dashboard"]
```

| Rule | Raised when one address | Severity |
|---|---|---|
| Port scan | is denied on 8 different ports within a minute | medium |
| Brute-force login | fails 5 logins within 5 minutes | high |
| Login after brute force | signs in after those 5 failures | critical |

**Stack:** Next.js (App Router, strict TypeScript), Tailwind, Supabase (Postgres, Auth, Realtime), Zod, Recharts, and a Python agent that uses only the standard library.

## Engineering decisions
- **One attack, one alert, even in parallel.** Ten simultaneous requests must not raise ten alerts. A lock per owner and address puts them in order, and a [test](tests/integration/detection.test.ts) sends the ten requests.
- **Storing and detecting cannot disagree.** The rules run [inside the transaction](supabase/migrations/20261221000003_detection_linear.sql) that stores the events. If one fails, neither happens, and a retry never counts twice.
- **Isolation lives in the database.** Row Level Security protects tables and live updates, so nobody can read the rows of another user, even without going through the interface. The [offensive tests](tests/integration/offensive.test.ts) attack it with forged tokens, joins and WebSocket listeners.
- **The agent survives outages.** Events, their ids and the log position are saved in one [SQLite transaction](agents/minisoc_agent). After a network failure or a crash it sends them again, and the server ignores the ones it already has.
- **Signing out clears every tab.** Next.js keeps the pages you leave in memory, so data of an account could reappear for the next one. Every page drops it when hidden, and a [browser test](tests/e2e/private.spec.ts) checks it.

More in [ARCHITECTURE](docs/ARCHITECTURE.md), with the options that were rejected and why.

![Live alerts, each with its severity, rule, source address and the reason it was raised](docs/images/alerts.png)

<details>
<summary>On a phone</summary>

<img src="docs/images/overview-mobile.png" width="320" alt="Overview on a phone: the steps of the attack stacked, with one cell per event">

</details>

## Security
Event data is written by attackers, so it is validated on the way in and only ever shown as plain text. Agent tokens can be revoked, and only their hash is stored. The [threat model and OWASP walk-through](docs/SECURITY.md) include a list of known limitations. The main ones:
- Attacks spread over many addresses, or slower than the thresholds, are not detected.
- The agent reads sshd logs only.
- The Content Security Policy still allows inline scripts, which Next.js needs for static pages.

## Run it locally
You need Node.js 22, a free [Supabase](https://supabase.com) project and, for the agent, Python 3.11 or later.

1. In Supabase, enable anonymous sign-ins and run the files of `supabase/migrations/` in order in the SQL Editor.
2. Create `.env.local` with `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY`.
3. Run `npm install` and `npm run dev`, then open http://localhost:3000.

That is enough for the demo. [DEPLOYMENT](docs/DEPLOYMENT.md) covers private accounts, agents and production, and [agents/README](agents/README.md) the agent.

## Tests
| Command | Covers |
|---|---|
| `npm test` | Unit tests, plus integration tests against a real Supabase project: rules, isolation, idempotency, quotas |
| `npm run test:agent` | The Python agent: parsing, log rotation, outages, crashes |
| `npm run test:e2e` | The main flows in Chrome, with several tabs and accounts |

The integration and browser tests need a [separate test project](docs/DEPLOYMENT.md#test-project). Without one, `npm test` runs the unit tests only, as CI does.

## Documentation
[Project](docs/PROJECT.md) · [Architecture](docs/ARCHITECTURE.md) · [Protocol](docs/PROTOCOL.md) · [Database](docs/DATABASE.md) · [Security](docs/SECURITY.md) · [Deployment](docs/DEPLOYMENT.md) · [Design](DESIGN.md) · [Roadmap](docs/ROADMAP.md) · [Progress](docs/PROGRESS.md)

## License
[MIT](LICENSE)
