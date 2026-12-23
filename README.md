# MiniSOC — Real-Time Security Monitoring Platform

A lightweight security event monitoring platform: agents send events over HTTPS, deterministic rules raise alerts, and a dashboard shows everything live over WebSocket (Supabase Realtime). Built as a learning and portfolio project.

> Status: M5. Public demo: https://minisoc.vercel.app (simulated data only).

Working today: isolated anonymous demo with an event simulator, authenticated ingestion, three detection rules, live events and alerts with filterable history, an overview with charts, and a Python agent for sshd logs. Next: more demo scenarios and hardening (see [ROADMAP](docs/ROADMAP.md)).

## Modes
- **Public Demo** — simulated data only, per-visitor isolated session.
- **Private Monitoring** — authenticated, real agents, RLS-isolated data.

## Stack
Next.js (App Router, TypeScript strict) · Tailwind · shadcn/ui · Recharts · Supabase (Postgres, Auth, Realtime, RLS) · Zod · Python agents · Vitest · Playwright · Vercel.

## Dashboard
Overview · Events · Alerts · Agents.

## Repository layout
```
src/{app,components,server,data,lib}   application
supabase/                              migrations, RLS, seed
agents/                                Python agents
labs/websocket/                        WebSocket learning labs (not deployed)
docs/                                  project documentation
```

## Quickstart
`npm install`, create `.env.local` with `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY`, then `npm run dev`. Note: with those variables set, `npm test` also runs integration tests that create users and rows in that Supabase project.

## Docs
[PROJECT](docs/PROJECT.md) · [ROADMAP](docs/ROADMAP.md) · [ARCHITECTURE](docs/ARCHITECTURE.md) · [PROTOCOL](docs/PROTOCOL.md) · [DATABASE](docs/DATABASE.md) · [SECURITY](docs/SECURITY.md) · [DEPLOYMENT](docs/DEPLOYMENT.md) · [PROGRESS](docs/PROGRESS.md)
