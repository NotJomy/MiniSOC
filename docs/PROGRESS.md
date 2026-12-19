# Progress

## Current: M1 — in progress (M1.1 and M1.2 done)
Done (M0):
- Repo inspected; empty `client/` and `server/` removed; `PORJECT.md` renamed to `PROJECT.md`.
- Created CLAUDE.md, `.claude/settings.json`, `.gitignore`, README.md and docs/*.

M1.1 done: Next.js 16 skeleton, TS strict, Tailwind, shadcn (radius 0), Vitest, typecheck script, validated public env, app shell with 4 routes. lint/typecheck/test/build green; 5 routes return 200 on `next start`.
Note: shadcn CLI added an unfamiliar `cn` npm package; replaced with clsx + tailwind-merge.
Note: Next 16 ships docs in `node_modules/next/dist/docs/` (see AGENTS.md); consult before using unfamiliar APIs.

M1.2 done: `events` table + RLS + `insert_demo_events` applied to the Supabase project (via SQL Editor, so CLI migration history does not record it); 7 integration tests (two anonymous users, quotas, 200-row cap) pass against it, 10/10 total.

## Decisions
- Monolithic Next.js at repo root (no `client/`/`server/`).
- Demo isolation via Supabase anonymous sessions + RLS.
- Private mode auth: magic link (approved).
- Skills: none now; `supabase-rls` at M1, `websocket-lab` with labs. Subagents: none until M6.
- Realtime via `postgres_changes` (RLS-aware).
- Git: small single-feature commits/pushes. Branch renamed `master` → `main`.
- UI: square corners only (no rounded boxes).

## Pending / open
- Secret-scanning hook: decide in M1.
- Verify Vercel/Supabase free-plan limits (M1).

## Next
M1.3 — anonymous session + Live Events over Realtime (needs owner approval to start).
