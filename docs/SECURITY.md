# Security

Secure by design. Details of mechanisms live in ARCHITECTURE.md; this file maps threats to mitigations and milestones.

## Threat model (STRIDE, per component)
| Component | Threat | Mitigation | M |
|---|---|---|---|
| Ingest API | Spoofing agent | hashed per-agent tokens, revocation | M2 ✔ |
| Ingest API | Replay / duplicates | timestamp window + unique `event_id` | M2 ✔ |
| Ingest API | Tampering/injection, oversized payloads | Zod strict, size limits, parameterized queries | M2 ✔ |
| Ingest API | DoS | Postgres rate limit per agent, body cap, Vercel Firewall rate limit per IP | M2/M6 ✔ |
| Dashboard | XSS via attacker-controlled log data | React escaping, no raw HTML, CSP, truncation | M1 |
| Dashboard | Cross-user data leak | RLS + isolation tests | M1 |
| Realtime/WS | Unauthorized subscription, CSWSH | JWT auth (no cookies), RLS-filtered changes, one channel/page | M1 |
| Realtime/WS | Message flooding / backpressure | UI throttle + cap, server quotas | M3/M6 ✔ |
| Demo | Abuse (storage/cost), anon sign-in spam | quotas, scheduled TTL cleanup, rate limit, CAPTCHA (Turnstile, verified by Supabase Auth) | M6 ✔ |
| Demo | Access to private data/agents | RLS + no agents in demo mode | M1/M6 ✔ |
| Login | Login CSRF, open redirect, account enumeration | PKCE magic link (verifier in the requesting browser), fixed redirect targets, same answer for unknown emails and for the email cooldown in the form | M4 |
| Secrets | Service-role key leak | server-only env, `.env*` ignored + denied in Claude settings | all |
| Audit | Repudiation | append-only `audit_log` (agent create/revoke) | M2 ✔ |

## OWASP coverage
Walked through in M6.5 (2026-12-24). Attacks are automated in `tests/integration/offensive.test.ts` (test project only); probes that need no session were also run against the public URL.

| Top 10 (2021) | State | Evidence or accepted risk |
|---|---|---|
| A01 Broken access control | mitigated | RLS and grants: every table and function attacked as a demo visitor and with the public key alone, over REST, GraphQL and Realtime; same-origin check on cookie endpoints |
| A02 Cryptographic failures | mitigated | HTTPS and HSTS; agent tokens of 256 random bits, only the SHA-256 stored; no secrets in the public JavaScript |
| A03 Injection | mitigated | Zod strict, parameterized queries, React escaping; hostile SQL and HTML stored literally |
| A04 Insecure design | partial | quotas at every layer; limits of detection listed below |
| A05 Misconfiguration | mitigated | security headers and CSP; `'unsafe-inline'` accepted (below) |
| A06 Vulnerable components | accepted | `npm audit` of production dependencies: 0 vulnerabilities (2026-12-24); no automatic alerts configured |
| A07 Authentication failures | mitigated | magic link with PKCE, CAPTCHA, rate limits; altered, unsigned and forged JWTs refused |
| A08 Integrity failures | mitigated | lockfile; idempotent ingestion; no deserialization of code |
| A09 Logging and monitoring | partial | `audit_log` for agents and an alert when an agent reaches its quota; failed sign-ins only appear in the Supabase logs |
| A10 SSRF | not applicable | the server requests no URL taken from users |

| WebSocket (OWASP cheat sheet) | State |
|---|---|
| Encrypted transport | only `wss://`, enforced by the CSP |
| Cross-site hijacking (CSWSH) | the socket is authenticated with a JWT in its messages, not with cookies: another site has nothing to ride on |
| Authorization per message | RLS is evaluated for every row and subscriber |
| Silent leaks | without a session, a listener was told when rows were inserted, though not which. Fixed by migration `20261224000002` and verified in production. Safe only while the publication sends inserts alone: Realtime does not apply RLS to deletes, and `id` is readable without a session |
| Input validation | clients send no data over it; rows received are validated with Zod |
| Flooding | server quotas on inserts, batched rendering, 200 connections (plan limit) |

## Offensive testing policy
Only against our own, authorized environments (local or own Vercel/Supabase project). Lab vulnerable servers bind to localhost only.

## Checklist per PR
No secrets in diff · RLS on new tables + test · Zod on new inputs · no raw HTML from data · no new dependency without justification.

## Known limitations
- "No sign-up" is enforced by the login form (`shouldCreateUser: false`), not by Supabase: its public Auth API can still create accounts, and tells known from unknown emails. Such an account owns no agents and sees no data of others (RLS).
- Ingest does one indexed DB lookup per request before any rate limit applies, so a flood of requests with random (well-formed) tokens costs one query each. The Vercel Firewall caps it at 120 requests a minute per IP and region, so a distributed flood still gets through.
- Replay protection is the ±5 min `X-MiniSOC-Timestamp` window plus `event_id` idempotency; the header is not signed, so a captured request can be replayed inside the window (it only re-sends events that deduplicate). Per-request HMAC is optional later.
- Rate limits use fixed windows taken from the start of the transaction: requests in flight when a window changes can set the counter back, so a burst at that instant gets some calls more than the limit. The row caps still apply.
- `set_alert_acknowledged` has no call limit: a visitor can keep rewriting the status of their own alerts. A counter would not help, because counting a call is a write too; only the size of the row and the CAPTCHA bound the cost.
- Detection groups by source IP: distributed attacks (many IPs) and attacks slower than the thresholds are not detected; events without `src_ip` are ignored.
- An account behind an already alerted IP that logs in without previous failures (password guessed at the first try) gets no alert of its own.
- Events re-sent under a new agent token count twice in detection (idempotency is per agent); use `agent-token rotate`, which keeps the agent id, instead of creating a new agent.
- The live view of the Alerts page shows the 50 newest alerts, so a flood of low-value alerts can push a critical one off it. It stays reachable in the history view, filtering by severity, and the Overview always reads the open critical ones (up to 50).
- Many anonymous sessions together can still evict other visitors' demo alerts through the global cap. The CAPTCHA and the limit of 30 anonymous sign-ins per hour and IP make it expensive, not impossible. Real alerts are never evicted.
- Storage is bounded per agent (docs/DATABASE.md, Retention), not in total: one agent that uses its whole quota every day keeps about 260 MB of typical events, or 340 MB of events of the maximum size. With several busy agents, lower `daily_quota_bytes` to stay within 500 MB.
- The daily quota of an agent can be used up with a stolen token, or without any: about 14,000 failed SSH logins are enough. Its later events are not analysed until the quota is raised or the UTC day ends. An `ingest_quota_reached` alert says so; detection then runs late, on the queued events. Rotating the token does not reset the quota.
- CSP allows `'unsafe-inline'` scripts (Next.js inline bootstrap). Accepted risk (M6): a nonce policy would make every page dynamic. Primary XSS defense remains React escaping (covered by a test).
