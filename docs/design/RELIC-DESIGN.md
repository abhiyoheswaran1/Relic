# Relic — Design

> Observe the behaviour. Reconstruct the system. Preserve the evidence.

Status: approved for Phase 0 + Phase 1. Later phases are sketched in
[`../plans/RELIC-DELIVERY-PLAN.md`](../plans/RELIC-DELIVERY-PLAN.md) and are out of scope for
the current build.

## 1. What Relic is

Relic reconstructs software from behaviour. A user gives Relic authorised access to a
functioning application, API, or legacy system. Relic observes it, explores it within stated
limits, runs controlled experiments, and builds an evidence-backed model of how the software
behaves. Every conclusion carries its provenance, confidence, and any contradictions. Relic
never presents a guess as an established fact.

This document specifies the first two phases only: the engineering operating system (Phase 0)
and the evidence foundation (Phase 1). It is deliberately narrow. Capture, the behaviour graph,
experiments, inference, artifact generation, and the Ghost API are named where they affect
today's boundaries, and are otherwise left to their own phases.

## 2. Scope of this build

In scope:

- **Phase 0 — Engineering operating system.** pnpm monorepo, strict TypeScript, CI, the
  Baseframe Labs developer tools wired into the workflow (ProjScan, AgentLoopKit, AgentFlight,
  VerisKit), `baseframe:sync` plus dependency-update automation, Impeccable, Stop Slop, a
  security baseline, and architecture decision records.
- **Phase 1 — Evidence foundation.** The domain model, project creation, authorisation
  declaration, exploration policy, an immutable content-addressed evidence store with redaction,
  the normalised event model, deterministic export/import with tamper-evidence, the `relic` CLI,
  and a local daemon plus web console that inspect projects, evidence, and events with provenance.

Out of scope, and deliberately not stubbed: the browser runtime, web and API adapters, capture,
the behaviour graph, experiments, the inference engine, artifact generators, and the Ghost API.
No placeholder packages stand in for these. Each arrives with its phase.

## 3. Principles that shape the code

- **Local-first.** Everything runs and stores locally. No telemetry. No source-data upload. A
  project is a portable directory that copies cleanly.
- **Authorised systems only.** A project cannot add a target until it holds an explicit
  authorisation declaration. Conservative exploration limits are the default.
- **Evidence before assertion.** Every stored fact is traceable to immutable evidence. Raw
  evidence is content-addressed and write-once.
- **No fake completeness.** The system distinguishes what it has verified from what it has only
  observed or inferred. This build makes no inferences, so it claims none.

## 4. Architecture

A pnpm workspace with TypeScript project references. A package exists only when it owns real
behaviour in this slice.

```
packages/
  core/            ULID ids, Result/error types, canonical hashing, redaction utilities,
                   structured logging, schema-version infrastructure
  domain/          Zod aggregates, schema versions, migration runner (Phase-1 aggregates only)
  events/          normalised event vocabulary and envelope (correlation, causation, redaction)
  evidence-store/  content-addressed write-once blob store with redaction pipeline and manifests
  policy/          authorisation declaration, exploration-policy schema, and a decide() evaluator
  storage/         SQLite project persistence plus deterministic export/import bundles
apps/
  cli/             the relic command-line interface
  daemon/          local HTTP API bound to loopback with a per-project token
  console/         React web console served by the daemon; design tokens live here
```

A shared `design-system` package is deferred until a second interface consumes the tokens; with
one consumer they live in the console. The `test-fixtures` package from the original sketch was
removed rather than shipped empty — tests use inline fixtures. Both choices follow the rule that a
package exists only when it owns real, shared behaviour.

Runtime choices, decided from the thesis and repository evidence rather than asked:

- TypeScript, strict, ESM. Node LTS (`engines >= 20`).
- Zod for runtime schemas — schemas are the single source of truth for every aggregate.
- better-sqlite3 for structured local storage; the filesystem for content-addressed evidence.
- ULID for immutable, sortable identifiers.
- Vitest and fast-check for tests; Playwright for console end-to-end coverage.
- Hono for the daemon; React and Vite for the console; pino for logging.

The rationale for the storage split and the local-web-console decision is recorded in
[`../decisions/0001-initial-architecture.md`](../decisions/0001-initial-architecture.md).

## 5. Storage model

A project is a portable directory:

```
<project>/
  relic.json         project descriptor and schema version
  project.db         SQLite: aggregates, events, evidence manifests
  evidence/
    ev/<aa>/<sha256>  content-addressed, write-once evidence blobs
```

SQLite holds structured records and evidence manifests — the hash and metadata of each blob, not
its bytes. Evidence blobs are content-addressed: the identifier is the SHA-256 of the stored
bytes. Recording identical bytes twice is idempotent. Nothing overwrites a blob.

## 6. Domain model

Phase-1 aggregates only: `ArchaeologyProject`, `Target`, `TargetFingerprint`,
`AuthorisationDeclaration`, `ExplorationPolicy`, `Session`, `Observation`, `EvidenceObject`,
`Event`, `ExportBundle`. Each carries an immutable ULID identifier, a `schemaVersion`, and
created/updated timestamps. Zod schemas define them. A migration runner ships now — with a single
version today — so later phases add aggregates without breaking existing projects. Aggregates for
later phases (behaviour nodes, experiments, hypotheses, inferences, confidence assessments) are
absent until those phases.

## 7. Evidence store and redaction

Recording an evidence object runs raw bytes through a redaction pipeline before anything touches
disk. The pipeline redacts secrets strictly — bearer tokens, authorization headers, API keys, and
common credential shapes — and masks personal data. It then hashes the redacted bytes, writes them
once to the content-addressed store, and records a manifest row holding the hash and the redaction
metadata: what was redacted and by which rule. Because redaction runs before storage, secrets
never land on disk in the clear. A test corpus of secret shapes asserts that no known pattern
survives redaction. Evidence hashes are independently verifiable.

## 8. Event model

Events share one envelope: `id`, `type` from a versioned vocabulary, `schemaVersion`, `timestamp`,
`sessionId`, `correlationId`, `causationId`, `actor`, `evidenceRefs`, and redaction metadata. The
Phase-1 vocabulary covers only what this slice emits — project and target lifecycle, session
start, and evidence attachment. Property-based tests assert envelope invariants and
serialisation round-trips.

## 9. Export and import

`relic export` writes a deterministic, portable archive: stable key ordering, canonical JSON, a
sorted evidence manifest, and a bundle manifest hash covering every record and blob. The bundle is
tamper-evident. `relic import` verifies the manifest hash and every blob hash before accepting a
bundle; a mismatch is rejected, never repaired. Export, import, and re-export are byte-stable, and
an integration test asserts it. Imported bundles are untrusted input: schema-validated,
hash-verified, and never executed.

## 10. Authorisation and policy

Every project requires an `AuthorisationDeclaration` — who owns the target, who authorised the
work, the target's identity, its environment, and an explicit acknowledgement — before any target
is added. The CLI and daemon enforce this; it is not advisory.

The `ExplorationPolicy` is a versioned schema with conservative defaults: conservative mode,
mutations off, destructive actions off, rate limits, and a confirmation list for sensitive
actions. The `policy` package ships a real evaluator, `decide(action, context) -> allow | deny |
confirm`, with tests, even though nothing explores in this slice. Phase 4 consumes the evaluator
unchanged. Building the policy engine before autonomous exploration is a requirement, honoured
early.

## 11. Interfaces

**CLI (`relic`).** `init`, `target add`, `auth declare`, `policy show/edit`, `evidence
record/list/verify`, `event list`, `export`, `import`, `verify`, `doctor`. Every read command
supports `--json` for scripting. Command names are provisional.

**Daemon.** A Hono HTTP API over storage and the evidence store, bound to `127.0.0.1`, guarded by
a per-project bearer token, with no telemetry and a strict content-security policy. Read-heavy in
this slice.

**Console.** React and Vite, served by the daemon. Screens: project overview, authorisation and
policy, an evidence browser with redaction badges, hashes, and provenance, and an event timeline.
Built through the Impeccable workflow with a forensic-instrument design direction. Provenance,
redaction, and integrity are visually first-class.

## 12. Security baseline

`SECURITY.md` plus threat-model, data-handling, and exploration-safety documents. This slice
addresses secret leakage into evidence (redaction before storage), tampered evidence and exports
(hash verification), poisoned import bundles (validate and verify, never execute), local exposure
(loopback binding and a token-guarded daemon), and cross-project leakage (per-project roots).
Target-content prompt injection and browser escape are documented now and enforced when the
browser runtime lands in Phase 2.

## 13. Testing and verdict

Vitest unit tests cover schemas, hashing, redaction, and the policy evaluator. fast-check property
tests cover event and evidence invariants and assert redaction never leaks. Integration tests
cover the create-record-export-import-verify round-trip. Playwright covers the console's project
and evidence flows. No opaque snapshot approvals. VerisKit orchestrates type checking, linting,
formatting, unit, integration, build, and end-to-end runs, and must return `verified` — not
`partial` — before the slice is called done. The verdict is reported verbatim.

## 14. Definition of done

A user can create a project, declare authorisation, add a target, configure exploration
boundaries, record redacted and hashed evidence, inspect evidence and events with provenance in the
console, export a portable tamper-evident archive, and re-import and verify it. Docs are updated,
the console has passed Impeccable review, prose has passed Stop Slop, AgentFlight evidence is
complete, VerisKit returns `verified`, the ProjScan review gate is satisfied, and the repository is
clean.
