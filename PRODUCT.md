# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users
- **Primary:** recruiters and technical reviewers who open the public demo for a few minutes, without an account, to judge the author's work.
- **Secondary:** the owner, signed in, watching events from their own authorized machines.

## Product Purpose
MiniSOC is a lightweight, real-time security monitoring platform, built to learn and as a portfolio piece. Agents send events over HTTPS, deterministic rules raise alerts, and a dashboard shows both as they happen. It succeeds when a visitor leaves convinced that this is a complete, finished product, from the agent to the dashboard.

## Positioning
A visitor can launch a simulated attack and see it detected live, on real ingestion, rules and storage, in a session that nobody else can see.

## Operating Context
- Four sections: Overview, Events, Alerts, Agents; plus Login (magic link).
- Events and Alerts have a Live and a History view, with filters kept in the URL.
- Public demo: simulated data only, an anonymous session per visitor, scenarios launched with buttons. A CAPTCHA may appear before the session starts.
- Private mode: real events from the owner's agents. The simulation buttons are not offered.

## Capabilities and Constraints
- Three detection rules: brute force, port scan, login after brute force; plus a notice when an agent reaches its daily quota.
- Alerts are open or acknowledged, and can be reopened. Incident management (comments, assignment) is out of scope, and so is AI.
- Event data is hostile input: it is always rendered as plain text, never as HTML.
- A strict Content Security Policy: no third-party scripts, fonts, images or connections in the browser, except Supabase and the CAPTCHA.
- Existing stack: Next.js App Router, Tailwind, shadcn/ui, Recharts. New dependencies need the owner's approval.
- Rows of one account must never stay on screen after a sign-out, in any tab.
- Severity has five fixed levels: critical, high, medium, low, info.

## Brand Commitments
- The name is MiniSOC. How it is presented may change.
- The interface is in English.

## Evidence on Hand
- Public demo: https://minisoc.vercel.app. Source: https://github.com/NotJomy/MiniSOC.
- Scope, architecture and threat model in `docs/`; the automated tests in `tests/` and `agents/tests/`.
- There are no customers, testimonials, usage figures or production deployments by others: do not invent any.

## Product Principles
- A first-time visitor understands what this is, and what to press, without help.
- What needs attention comes before what merely happened.
- Show real states: loading, live, reconnecting, empty and failed are never confused with one another.
- Every number and claim on screen is true, and known limits are stated.

## Accessibility & Inclusion
WCAG 2.2 level AA is a requirement: contrast, keyboard use and screen readers. Severity is never told by color alone.
