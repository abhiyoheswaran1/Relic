# 0001 — Initial architecture

- Status: accepted
- Date: 2026-07-19
- Deciders: founding team

## Context

Relic reconstructs software behaviour from authorised black-box observation and must preserve the
evidence behind every conclusion. It handles sensitive systems, credentials, and observed traffic,
so it defaults to local execution and storage. The first build covers the engineering operating
system and the evidence foundation. Several structural choices set the shape of everything that
follows and are costly to reverse later.

## Decisions

### D1. pnpm monorepo with TypeScript project references

A monorepo keeps the observation, inference, and generation layers in one place with explicit
package boundaries. pnpm is already available in the environment and handles workspaces well.
Packages are created only when they own real behaviour, so the tree stays honest rather than
filling with interface-only stubs.

### D2. SQLite for structured records, content-addressed filesystem for evidence

Evidence blobs are large and must be immutable. Content-addressing by SHA-256 makes them
write-once and independently verifiable, and makes re-recording idempotent. Structured records and
evidence manifests belong in SQLite, which is embedded, portable, and requires no server. A graph
database is not justified yet; the behaviour graph in Phase 3 will be evaluated against real query
needs and can start on relational tables.

### D3. Local web console backed by a local daemon, not Electron

A local daemon serving a web console is a simpler first architecture than packaging a desktop
application, and it keeps local execution obvious. The daemon binds to loopback and requires a
per-project token. This can grow into a hosted control plane later without changing the core
engine, which must remain usable locally.

### D4. Zod schemas as the single source of truth for the domain

Runtime validation matters when the system ingests untrusted observations and import bundles. Zod
schemas define each aggregate once and back both static types and runtime checks. A migration
runner ships from the start so schema versions evolve safely.

### D5. Policy engine before autonomous exploration

The exploration policy and its `decide()` evaluator are built and tested in Phase 1, before any
capability that could act on a live system exists. This enforces the safety-first requirement
structurally rather than by convention.

## Consequences

- The package boundaries add surface area early, in exchange for testable, independently
  understandable units.
- Content-addressed evidence gives verifiable provenance but requires a redaction pass before
  storage, since blobs cannot be edited after the fact.
- The local daemon adds a process to run, in exchange for a clean path to a future hosted plane.
- Choosing relational storage now means the graph layer must justify any move to a graph database
  later with real query evidence.
