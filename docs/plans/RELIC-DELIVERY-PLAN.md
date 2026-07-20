# Relic — Delivery Plan

This plan sequences the whole product but commits only to Phase 0 and Phase 1. Later phases are
recorded so today's boundaries make sense, not scheduled.

## Committed now

### Phase 0 — Engineering operating system

Deliver a repository that a fresh clone can install, validate, and run, with the Baseframe
workflow dogfooded from the first task.

- pnpm monorepo, strict TypeScript, shared tooling (ESLint, Prettier, Vitest).
- CI that runs the full verification set.
- Baseframe tools installed and wired: ProjScan, AgentLoopKit, AgentFlight, VerisKit.
- `scripts/baseframe-sync.ts` and `npm run baseframe:sync`.
- Dependency-update automation that proposes Baseframe updates through pull requests without
  bypassing verification.
- Impeccable initialised with a real `PRODUCT.md` and design direction.
- Stop Slop in the prose loop.
- Security baseline documents.
- `docs/engineering/BASEFRAME-WORKFLOW.md` and `docs/engineering/TOOLCHAIN-RESOLUTION.md`.

Exit criteria: fresh clone installs, validates, and runs; Baseframe tools work; verification
returns an honest verdict; documentation explains the workflow.

### Phase 1 — Evidence foundation

Deliver the ability to create a project, record evidence, and verify its integrity, with a CLI and
a local console.

- Domain model and migration runner.
- Project creation, authorisation declaration, exploration policy.
- Immutable content-addressed evidence storage with redaction.
- Normalised event model.
- Deterministic export/import with tamper-evidence.
- The `relic` CLI.
- The local daemon and web console evidence viewer.

Exit criteria: a user can create a project, record evidence, inspect it with provenance, and
export and re-import a verifiable archive.

## Delivered beyond the initial commitment

- **Phase 2 — Manual web capture (delivered).** Controlled Chromium runtime, page capture (DOM,
  accessibility tree, screenshot, network, console) as redacted evidence, policy-checked
  navigation, and an inspectable observation sequence. `relic capture` and a console Workflow view.
- **Phase 3 — Behaviour graph (delivered).** Screens, controls, and transitions derived from the
  append-only observation log, each with provenance, capture count, and observed/confirmed status.
  A `/api/graph` endpoint and a console Behaviour graph view.
- **Phase 4 — Hypotheses and experiments (delivered).** Hypothesis and experiment aggregates, a
  read-only differential runner (URL-parameter variation, no mutation), a documented confidence
  heuristic whose basis is always shown, contradiction handling, and human confirmation. Only
  read-only experiments run; mutating and destructive experiments are refused before any capture.
  `relic hypothesis`, `relic experiment run`, `relic claims`, and a console Claims view.
- **Phase 5 — Artifact generation (delivered).** Evidence-backed functional specification, evidence
  report, and Playwright regression suite. Established rules are separated from tentative ones; only
  safe-to-generate claims become assertions; confirmed screens become navigation tests; unconfirmed
  claims are skipped placeholders. A generated suite runs green against a captured demo target.
  `relic generate` and a console Artifacts view.

- **Phase 6 — Ghost API foundation (delivered).** Semantic operation model, browser-backed
  read-only execution, and outcome verification: a call is verified only when the promised output
  fields are observed, so completing a navigation is never mistaken for the business result. A
  `GhostClient` SDK, `relic ghost` CLI commands, a console Ghost API view, and export format v3.
  Read-only only, consistent with the Phase-4 safety posture; mutating operations are refused.
- **Phase 7 — Autonomous bounded exploration (delivered).** A coverage-guided planner that walks the
  same-origin link graph within the policy budget/depth/rate limits, captures new screens, prevents
  loops, and defers sensitive links (delete, payment, sign-out, mutation, and the policy's
  confirmation list) to a human approval queue rather than following them. Runs are persisted and
  accountable. `relic explore`, `/api/exploration`, a console Exploration view, and export format v4.

- **Phase 8 — API archaeology (delivered).** `@relic/api-adapter` reconstructs an HTTP API contract
  from read-only probes (GET/HEAD only; mutating methods refused). It infers and merges JSON schemas
  across observations (nullable/optional handled), collapses path ids to `{id}`, detects pagination
  and rate-limit signals, and generates a candidate OpenAPI 3.1 that describes only what was observed.
  `relic api probe|list|openapi`, `/api/endpoints`, a console API-contract view, and export format v5.
  Read-only, consistent with the Phase-4 safety posture.

## Recorded, not scheduled

- **Phase 9 — Replacement scaffold research.** Behaviour-backed acceptance packs, candidate domain
  model, replacement scaffold, differential verification. The last phase, and explicitly a research
  prototype in the brief.

## Working method

Each meaningful unit of work runs the Baseframe loop: ProjScan for repository state and risk,
AgentLoopKit for the task contract, AgentFlight for the flight record, VerisKit for the verdict,
and the ProjScan review gate before the work is called reviewable. Substantial prose passes Stop
Slop. Substantial UI passes the appropriate Impeccable review.
