# Progress

## Current: M7, the last milestone (public demo: https://minisoc.vercel.app)
Done (M0):
- Repo inspected; empty `client/` and `server/` removed; `PORJECT.md` renamed to `PROJECT.md`.
- Created CLAUDE.md, `.claude/settings.json`, `.gitignore`, README.md and docs/*.

M1.1 done: Next.js 16 skeleton, TS strict, Tailwind, shadcn (radius 0), Vitest, typecheck script, validated public env, app shell with 4 routes. lint/typecheck/test/build green; 5 routes return 200 on `next start`.
Note: shadcn CLI added an unfamiliar `cn` npm package; replaced with clsx + tailwind-merge.
Note: Next 16 ships docs in `node_modules/next/dist/docs/` (see AGENTS.md); consult before using unfamiliar APIs.

M1.2 done: `events` table + RLS + `insert_demo_events` applied to the Supabase project (via SQL Editor, so CLI migration history does not record it); 7 integration tests (two anonymous users, quotas, 200-row cap) pass against it, 10/10 total.
M1.3 done: anonymous session, session proxy (Next 16 `proxy.ts`), Live Events page over Realtime with backfill on (re)connect; 14/14 tests incl. Realtime isolation. Not yet checked by hand in a browser (needs the M1.4 simulate button for visible events).
M1.4 done: `POST /api/demo/simulate` (3 scenarios), Simulate buttons, security headers + CSP. Headers and abuse cases (403/401/400) checked against `next start`; 429 verified against Supabase. CSP checked in Chrome on 2026-12-21: the only violation was Zod's `eval` probe, fixed with `jitless` in `src/instrumentation-client.ts`; a headless run against the local production build then showed 0 issues and live events arriving.
M1.5 done: deployed to Vercel; headers and abuse cases verified on the public URL. Code/security review findings fixed (migration `20261219000000_demo_limits`, applied via SQL Editor); 34/34 tests pass.
Deferred to M6: CAPTCHA on anonymous sign-in, separate Supabase project for integration tests.

M2 (authenticated ingestion): 108/108 tests pass against Supabase; deployed to Vercel.
- M2.1 migrations `20261220000000_ingest` + `20261220000001_ingest_review_fixes` (applied via SQL Editor): `agents` (hashed tokens), `rate_limits`, append-only `audit_log`, `ingest_events`.
- M2.2 Zod strict schemas and token utilities (`src/lib`). M2.3 `POST /api/ingest` (token → ±5 min timestamp → 60 req/min per agent → validation → idempotent insert). M2.4 `npm run agent-token` CLI (create/revoke/list).
- `/security-review`: no findings. `/code-review` fixed: per-owner unique key shadowing events across agents, demo cap deleting real events, out-of-range timestamps reported as duplicates, CLI token loss on audit failure.
- Verified on the public URL (2026-12-20, throwaway user and agent, deleted afterwards): valid event 200; same event again `duplicates:1`; batch 200; no/fake token 401; stale timestamp 401; unknown field and bad JSON 400; 300 KB body 413; revoked token 401; exactly 3 rows stored; `Cache-Control: no-store`. The 429 path is covered by integration tests only.
- Known limits (docs/SECURITY.md): token lookup precedes rate limiting; body is read before auth when `Content-Length` is absent; no retention for ingested rows.

M3 (detection + alerts): 135/135 tests pass against Supabase (repeated full runs hit its hourly limit on anonymous sign-ins). 3 rules, `alerts` table, live Alerts page.
- Migrations `20261221000000_detection` + `20261221000001_detection_sliding_window` + `20261221000002_detection_clusters` + `20261221000003_detection_linear` (applied via SQL Editor). The first used fixed-window counters; `/code-review` found a false critical alert, missed attacks across windows and a possible cleanup deadlock, so the second counts events over a sliding window. The third fixes its review: bounded scans for batches mixing old and recent events, and one critical alert per compromised account. The fourth fixes the review of the third: one-pass evaluation, no alert flood behind a shared IP, demo cleanup without lock waits. It has not had a `/code-review` of its own.
- Load check (2026-12-21, temporary user, deleted afterwards): with 20,000 events from one IP in 5 minutes, a late batch of 100 takes 270–420 ms round trip, against about 195 ms for a source without history.
- Independent `/security-review` of the first three migrations: no findings. Its side note led to rejecting NUL characters in `/api/ingest`.
- 10 parallel requests ⇒ exactly 1 alert; retries, late events, window boundaries and cross-user isolation (SELECT and Realtime) are covered by integration tests. The cleanup deadlock fix has no test.
- Checked in headless Chrome against the local production build: alerts appear live, 0 CSP issues.
- Two older integration tests depended on the wall clock and were made deterministic.

M4 (Python agent + Agents page): 114 unit + 58 integration tests pass against Supabase, plus 38 agent tests (`npm run test:agent`). No new migrations or npm packages.
- M4.1 `POST /api/agents/heartbeat`, authentication shared with ingest, `agent-token rotate` (same agent id, so re-sent events still deduplicate).
- M4.2 private sign-in with magic link (PKCE); checked by hand with a real email. M4.3 Agents page (online/stale/never seen/revoked, server clock, polled every 15 s); online → stale checked by hand.
- M4.4 `agents/`: sshd log → SQLite queue → HTTPS, standard library only (behavior and limits in agents/README.md).
- End-to-end run against the local production build and Supabase (temporary user, deleted afterwards): outage, kill and log rotation while stopped ⇒ exactly 36 of 36 events, one alert per rule; revoked agent stops with exit code 3 and keeps its queue.
- `/security-review`: no findings. `/code-review`: 10 findings fixed, among them private rows left on screen after sign-out, a network failure replacing the private session with a demo one, lines lost with `dateext`/`copytruncate` rotation, and queued test events reaching another server. The fixes have not had a `/code-review` of their own; offline sign-out is covered by unit tests of the session layer only.
- Deployed and verified on the public URL (2026-12-22): pages 200; missing/fake tokens 401; `/api/agents` without session 401 and `no-store`; forged login callback returns to `/login`; cross-origin simulate 403; security headers present. Checked by hand by the owner: magic-link sign-in, agent sending to production, sign-out clearing the other tab.
- Integration tests use 6 anonymous sign-ins per run instead of 16 (Supabase allows 30 per hour).

M5 (Overview + history): 139 unit + 69 integration + 38 agent tests pass against Supabase. New dependency: `recharts` (loaded only by the Overview).
- M5.1 migrations `20261223000000_overview` (`overview_stats`) + `20261223000001_events_severity_index` (applied via SQL Editor). Indexes decided with `EXPLAIN` on 100,000 events; measurements and rejected candidates in docs/DATABASE.md.
- M5.2/M5.3 `Live | History` tabs on Events and Alerts: filters in the URL (strict Zod), keyset pagination on (time, id) with the microseconds kept. Integration tests walk all pages with tied timestamps and inserts in between.
- M5.4 Overview: range, totals, events by severity, alerts by rule, top IPs; polled every 15 s. `critical` is now a darker red everywhere (it was hard to tell from `high`).
- `/code-review` and `/security-review` found the same issue (medium): Next keeps left pages hidden with their state (`cacheComponents`), so after a sign-out in another tab the previous user's data could reappear. Reproduced in headless Chrome, fixed in all four data hooks (Live and Agents had it since M1/M4) and checked again. No automated test covers it (needs a browser: Playwright, M7). The fix has not had a `/code-review` of its own.
- Checked in headless Chrome against the local production build: filters, back button, invalid links, network failure and recovery, sign-out from another tab; 0 CSP issues.
- Deployed and verified on the public URL (2026-12-23): pages 200, `/api/agents` without session 401, simulation, alerts and history working, no data left after a sign-out in another tab. Checked by hand by the owner: the same on Agents with the private account.

M6 (demo scenarios + hardening), plan approved 2026-12-24: M6.1 test project, M6.2 scheduled cleanup and retention, M6.3 scenarios, M6.4 CAPTCHA and firewall, M6.5 offensive tests and reviews.
- M6.1 integration tests run against a separate Supabase project, read only from `.env.test.local`; the production host is refused (setup in docs/DEPLOYMENT.md). 146 unit + 69 integration + 38 agent tests pass against it.
- M6.2 migrations `20261224000000_retention` + `20261224000001_retention_review_fixes`: `pg_cron` cleanup, retention, daily storage quota per agent in bytes (replaces the planned row cap, see docs/DATABASE.md), `service_role` reduced to `SELECT` on `events`. `/security-review`: no findings. `/code-review`: 4 findings fixed in the second migration (silent loss of detection over the quota, wrong advice on token rotation, visitors deleted with the page open, one failure undoing the whole cleanup). These fixes have not had a review of their own (M6.5). 146 unit + 71 integration + 38 agent tests pass against the test project.
- M6.2 deployed and verified on the public URL (2026-12-24): 4 jobs active, simulation raises its 3 alerts, a second session sees nothing, visitors cannot run the cleanup (42501). Real ingestion in production was not exercised after the migration.
- M6.3 scenarios `full_attack` (scan, brute force, access: exactly one alert per rule) and `distributed` (one IP per attempt: no alert, shows a known limit), with a note on what to expect and on the silence after an alert. The API takes only the scenario name; the server decides the events. 149 unit + 71 integration + 38 agent tests pass; checked in headless Chrome (desktop and mobile), 0 CSP issues. `/code-review`: 2 findings fixed. No migrations.
- M6.4 Turnstile CAPTCHA on demo sessions and login (optional, by site key) and a Vercel Firewall rate limit. 159 unit + 71 integration + 38 agent tests pass, plus 2 opt-in tests of what Supabase enforces (anonymous, magic link and password sign-ins need a token; refresh and the admin API do not). `/code-review`: 2 findings fixed (demo session replacing a private one, hidden tab blocking the others); the fixes have not had a review of their own (M6.5).
- M6.4 verified on the public URL (2026-12-24): sign-in without a token or with a fake one refused (`captcha_failed`); the firewall answers 429 from request 121 on all of `/api/`, pages keep working, and it recovers within a minute. Checked by hand by the owner in a private window: demo, simulation and magic link.
- M6.5 offensive tests against the test project (`tests/integration/offensive.test.ts`), OWASP walk-through in docs/SECURITY.md, and migrations `20261224000002` to `20261224000004`. Found and fixed: Realtime told subscribers without a session that a row had been inserted; the demo cleanup could take seconds with a stale cached plan and hold the connections of everybody else (docs/DATABASE.md); late rows after a sign-out; a tab waiting for the CAPTCHA although another one had signed in. `/security-review`: no findings. `/code-review`: 5 findings; fixed a page that claimed to be live before subscribing, missing attacks without a session and two inaccurate claims in docs/SECURITY.md; rate limits at a window change recorded there as a known limit. 161 unit + 79 integration + 38 agent tests pass.
- M6.5 deployed and verified on the public URL (2026-12-24): with the public key alone, 0 rows and count 0 on events and alerts, other columns and internal functions refused (42501), and a listener without a session heard nothing while the owner ran a simulation. Checked by hand by the owner: live events, the 3 alerts, and returning to Live Events from Overview.

M6b (open/acknowledged alerts): migration `20261225000000_alert_status` (`acknowledged_at`, changed only by `set_alert_acknowledged`), Status column with Acknowledge/Reopen, status filter in History. 163 unit + 81 integration + 38 agent tests pass; checked in headless Chrome against a fictitious backend. Acknowledging does not change detection, and other open tabs see it when they read the data again (Realtime still sends inserts only).
- `/security-review`: no findings. `/code-review`: 2 findings fixed (an older read undoing the change on screen, unit-tested only; an alert already deleted by the cleanup), 1 recorded as a known limit in docs/SECURITY.md. The fixes have not had a review of their own.

M7 (portfolio polish), plan approved 2026-12-24: M7.1 E2E tests, M7.2 visual redesign (mockup first), M7.3 README, M7.4 closing (docs, MIT license, GitHub Actions for lint, types, unit tests and build).
- M7.1 Playwright against the test project (`npm run test:e2e`): the demo from attack to acknowledged alert, over two tabs and with a second visitor; sign-out in another tab, hidden pages included; history. They found the alerts table widening the page at 1280 px (M6b), fixed.
- M7.2 redesign, plan approved 2026-12-24 (a: base style, b: attack data, c: Overview, d: other pages, e: verification). M7.2a done: one dark theme, Atkinson Hyperlegible, new severity colors checked for contrast and color blindness, visible keyboard focus, new side navigation.
- M7.2b data of the attack (`src/lib/attack.ts`, no interface yet): alerts of one address up to 5 minutes apart are one attack; it includes events that arrived while the rules were silent, and claims an intrusion only into an account that was being guessed. No migrations. 179 unit + 84 integration + 3 E2E tests pass.
- M7.2c the new Overview: first visit with one main action, the attack step by step with its alerts, then everything received in the range (default now the last hour). 188 unit + 6 E2E tests pass. An E2E run uses about 8 anonymous sign-ins and an integration run 6: several runs in an hour reach the limit of Supabase (30), and the tests fail with 429.
- M7.2d the other pages: one table for events, alerts and agents that stacks its rows when it has little width (no sideways scrolling), one menu to run attacks, one time format, larger controls on phones. 193 unit + 6 E2E tests pass; checked in headless Chrome from 390 to 1440 px, agents included.
- M7.2e verification: `/security-review`: no findings. `/code-review` of the whole redesign: 10 findings fixed, among them an intrusion claimed because of a typo after the sign-in, an open critical alert pushed off the Overview by 50 newer ones, stored events reported as deleted, a quota alert that did not name its agent, and visitors with older events sent back to the first-visit page. The fixes have not had a review of their own. The attack query needs no new index (docs/DATABASE.md). DESIGN.md added. 196 unit + 85 integration + 6 E2E tests pass (integration: full run before the fixes, `attack.test.ts` again after them). Not checked with a real screen reader.
- M7.2 deployed and verified on the public URL (2026-12-24): pages 200, security headers present, missing sessions and tokens 401, cross-origin simulation 403. Checked by hand by the owner: full attack with its 3 alerts, acknowledging, distributed attack, and the private account in Overview and Agents.
- M7.3 README rewritten (demo first, diagram, rules, five decisions with their evidence, known limits), with three screenshots of simulated data in `docs/images/`. Its steps were followed in a clean clone: install, unit tests and dev server work; the Supabase step was not repeated from zero. PRODUCT.md published, because DESIGN.md refers to it.
- M7.4 MIT license; CI on GitHub Actions without secrets (lint, types, unit tests, build, agent tests); a check of the public demo and its database every four hours, which also counts as activity for Supabase; description and topics of the repository. Every step of the web job and the health check pass locally. No secret-scanning hook: GitHub already scans the repository and blocks pushes with known secrets.

## Decisions
- M6: real events kept 30 days and alerts 90, plus a daily storage quota per agent; CSP keeps `'unsafe-inline'` as an accepted risk; open/acknowledged alerts go in a mini-milestone before M7.
- Monolithic Next.js at repo root (no `client/`/`server/`).
- Demo isolation via Supabase anonymous sessions + RLS.
- Private mode auth: magic link (approved).
- Skills: none now; `supabase-rls` at M1, `websocket-lab` with labs. Subagents: none (`/security-review` covers it).
- Realtime via `postgres_changes` (RLS-aware).
- Git: small single-feature commits/pushes. Branch renamed `master` → `main`.
- UI: no fixed visual rules (2026-12-24); the square-corner rule was dropped for the M7.2 redesign. Product constraints are in PRODUCT.md.

## Pending / open
- Watch: on 2026-12-24 the integration test "parallel identical requests store exactly one row" (`ingest-db`) hit its 5 s timeout once in three full runs. Cause unknown; not reproduced in 2,470 parallel requests, alone and under load. If it happens again, export the Postgres logs of that minute before re-running, and do not raise the timeout.
- Not checked with a real screen reader. The fixes of the M7.2e review have not had a review of their own.
- Live alerts raised at the same instant are not ordered by severity: the critical one can appear below the others.

## Next
All milestones done. Optional: the WebSocket labs (docs/ROADMAP.md).
