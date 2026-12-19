# Progress

## Current: M1 — in progress (M1.1–M1.4 done)
Done (M0):
- Repo inspected; empty `client/` and `server/` removed; `PORJECT.md` renamed to `PROJECT.md`.
- Created CLAUDE.md, `.claude/settings.json`, `.gitignore`, README.md and docs/*.

M1.1 done: Next.js 16 skeleton, TS strict, Tailwind, shadcn (radius 0), Vitest, typecheck script, validated public env, app shell with 4 routes. lint/typecheck/test/build green; 5 routes return 200 on `next start`.
Note: shadcn CLI added an unfamiliar `cn` npm package; replaced with clsx + tailwind-merge.
Note: Next 16 ships docs in `node_modules/next/dist/docs/` (see AGENTS.md); consult before using unfamiliar APIs.

M1.2 done: `events` table + RLS + `insert_demo_events` applied to the Supabase project (via SQL Editor, so CLI migration history does not record it); 7 integration tests (two anonymous users, quotas, 200-row cap) pass against it, 10/10 total.
M1.3 done: anonymous session, session proxy (Next 16 `proxy.ts`), Live Events page over Realtime with backfill on (re)connect; 14/14 tests incl. Realtime isolation. Not yet checked by hand in a browser (needs the M1.4 simulate button for visible events).
M1.4 done: `POST /api/demo/simulate` (3 scenarios), Simulate buttons, security headers + CSP. Headers and abuse cases (403/401/400) checked against `next start`; 429 verified against Supabase. CSP not yet checked in a real browser.

## Decisions
- Monolithic Next.js at repo root (no `client/`/`server/`).
- Demo isolation via Supabase anonymous sessions + RLS.
- Private mode auth: magic link (approved).
- Skills: none now; `supabase-rls` at M1, `websocket-lab` with labs. Subagents: none until M6.
- Realtime via `postgres_changes` (RLS-aware).
- Git: small single-feature commits/pushes. Branch renamed `master` → `main`.
- UI: square corners only (no rounded boxes).

## Pending / open
- Confirm Vercel Hobby non-commercial wording. Secret-scanning hook still undecided.

## Next
M1.5 — in progress: waiting for the owner to import the repo into Vercel.
