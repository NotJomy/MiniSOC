# MiniSOC — Project

Lightweight real-time security monitoring platform. Learning + portfolio project.

## Goals
- Learn the WebSocket protocol and its real-world use.
- Practice security log analysis and deterministic threat detection.
- Build a secure, maintainable full-stack app, publicly deployed from the first functional milestone (M1).
- Grow in small, verifiable milestones; avoid unnecessary complexity.

## Modes
| Mode | Data | Access |
|---|---|---|
| **Public Demo** | Simulated only | Public (Supabase anonymous session per visitor, RLS-isolated, quotas + TTL) |
| **Private Monitoring** | Real events from authorized agents | Supabase Auth (magic link), RLS, per-agent revocable credentials |

The demo never touches real agents or private data.

## MVP scope
**In:** authenticated HTTPS event ingestion (validate + normalize), storage, real-time Live Events (Supabase Realtime), 3 deterministic detection rules, alerts (open/acknowledged), agent status (heartbeat), historical queries, demo scenarios, 4-section dashboard (Overview, Events, Alerts, Agents), agent credential management.

**Out:** AI, multi-agent systems in the product, incident management, SIEM-grade correlation, user-editable rules, multi-tenancy/orgs, exports, external notifications, Redis/Express/Prisma/Docker/extra services.

## Stack
See @CLAUDE.md. Rationale and constraints: ARCHITECTURE.md.

## Learning track
`labs/websocket/` — independent exercises (not started, never deployed): RFC 6455, Upgrade handshake, frames/opcodes, ping/pong, close codes, reconnection, connection auth, subscriptions, CSWSH, backpressure, native WS vs Supabase Realtime. Schedule in ROADMAP.md.

## Minimal SOC glossary
- **Event**: a normalized record of something that happened (login failure, firewall deny).
- **Alert**: a detection rule fired over one or more events.
- **Agent**: a collector that forwards events to the platform.
- **Rule**: deterministic condition over events within a time window.
