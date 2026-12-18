# Progress

## Current: M0 — planning & setup (approved by owner)
Done:
- Repo inspected; empty `client/` and `server/` removed; `PORJECT.md` renamed to `PROJECT.md`.
- Created CLAUDE.md, `.claude/settings.json`, `.gitignore`, README.md and docs/*.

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
M1 — skeleton + first public Vercel deploy (needs owner approval to start).
