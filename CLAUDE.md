# MiniSOC

Real-time security monitoring platform (learning + portfolio project). Next.js (App Router, strict TS) + Tailwind + shadcn/ui + Recharts on Vercel; Supabase (Postgres, Auth, Realtime, RLS); Zod; Python agents; Vitest + Playwright.

Current state and next steps: @docs/PROGRESS.md — milestones: @docs/ROADMAP.md.
Other docs (read on demand): docs/ARCHITECTURE, PROTOCOL, DATABASE, SECURITY, DEPLOYMENT, PROJECT.

## Commands
- `npm run dev | lint | typecheck | test | build`
- Filter long output (`| tail -40`).

## Architecture rules
- Modular monolith. Layers: `src/app` (UI + thin route handlers) → `src/server` (business logic) → `src/data` (only layer touching Supabase). `src/lib` = pure utils + Zod schemas.
- Vercel serverless: NO persistent WebSocket servers, NO in-memory state. Persist state in Postgres; handle duplicates and concurrency.
- WebSocket for the dashboard = Supabase Realtime only. `labs/websocket/` is study material, never deployed.
- Python agents live in `agents/`, send events over authenticated HTTPS.
- Out of MVP scope: AI, incident management, Redis, Express, Prisma, Docker, extra services.

## Security (non-negotiable)
- Never expose or commit the Supabase service-role key or any secret; never `NEXT_PUBLIC_*` for secrets. Do not read `.env*` files.
- RLS enabled on every table, with a test proving cross-user isolation.
- Zod `.strict()` validation with size limits on every external input.
- Never render event data as HTML (no `dangerouslySetInnerHTML`).
- Offensive testing only against our own, authorized environments.

## Workflow
- Work in small milestones; plan first, wait for my approval, never auto-advance to the next milestone.
- Do not commit, push, deploy, install dependencies, or make major architectural changes without asking. No destructive commands without authorization.
- Do not add out-of-scope features or unjustified dependencies.
- Never claim something works without having run it; report real output.
- Verify before done: lint + typecheck + tests + build; then `/code-review` and `/security-review` for security-relevant changes.
- Git: small, single-feature commits and pushes (one logical change each, Conventional Commits style). Commit/push only after my approval; no giant milestone commits.
- Update docs/PROGRESS.md at the end of each milestone. Keep docs concise; each fact lives in one doc.

## Frontend style
- Square corners by default (shadcn `--radius: 0`) to avoid a generic component look. Rounded corners are allowed on a few deliberate components (e.g. status dots, an occasional badge/avatar), but not everywhere. Keep the current look.

## Language
- Code, comments, commits, and docs in English. Explanations and concept teaching to me in Spanish.
- When using WebSocket concepts, explain the protocol underneath (handshake, frames, close codes) rather than hiding it behind the library.
