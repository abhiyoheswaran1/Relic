# Changelog

All notable changes to Relic are recorded here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and Relic uses
[Semantic Versioning](https://semver.org/spec/v2.0.0.html). While Relic is
pre-1.0, minor versions may include breaking changes.

## [Unreleased]

The engineering foundation (Phase 0), the evidence foundation (Phase 1), manual
web capture (Phase 2), the behaviour graph (Phase 3), hypotheses and experiments
(Phase 4), artifact generation (Phase 5), the Ghost API foundation (Phase 6),
autonomous bounded exploration (Phase 7), and API archaeology (Phase 8).

### Added

- **API archaeology (`@relic/api-adapter`).** Reconstructs an HTTP API contract
  from read-only probes. It issues only safe requests (GET, HEAD) — mutating
  methods are refused before any request — and records each exchange as redacted
  evidence, stripping credential headers. It infers a JSON schema from observed
  response bodies and merges observations so a field seen once as null becomes
  nullable and a field absent in one response becomes optional. Path identifiers
  collapse (`/users/1`, `/users/2` → `/users/{id}`), and pagination and
  rate-limit signals are detected. It generates a candidate OpenAPI 3.1 document
  that describes only what was observed, honest about coverage. `http-api`
  targets now do useful work.
- **CLI.** `relic api probe --target <id> --path /...`, `relic api list`, `relic
  api openapi --target <id> --out <file>`.
- **Console.** An API contract view listing reconstructed endpoints with their
  statuses, query params, observation counts, and signals.
- Export format v5 carries API endpoints; round-trip verified.

### Added (earlier in this cycle)

- **Exploration (`@relic/exploration`).** A coverage-guided, bounded explorer. It
  walks the same-origin link graph from seed URLs within the policy's budget,
  depth, and rate limits, capturing each new screen as evidence and preventing
  loops by tracking visited routes. It never follows a link that looks sensitive:
  anything matching a confirmation-required category (delete, payment, sign-out,
  mutation, and the policy's own list) is placed in an approval queue for a human
  rather than taken. External links are recorded but not followed. Every run is
  persisted with its budget, coverage, stop reason, and deferred actions, so it is
  fully accountable. Read-only, consistent with the Phase-4 safety posture.
- **CLI.** `relic explore --target <id> [--seed <url>...]`.
- **Console.** An Exploration view showing each run's coverage and a highlighted
  approval queue of deferred sensitive actions.
- Export format v4 carries exploration runs; round-trip verified.

### Added (earlier in this cycle)

- **Ghost API (`@relic/ghost-api`).** A stable programmatic surface over a system
  that may have no formal API. Define a named read-only semantic operation
  (`delivery.options`, `invoice.lookup`) with an input schema, a URL template,
  and declared output fields; call it by name and receive a verified result. The
  operation verifies its outcome: a call is `verified` only when the fields it
  promised were actually observed, so completing a navigation is never mistaken
  for the business result. Missing fields yield `unverified` or `failed`, never a
  false success. Every call is policy-checked, recorded as an invocation, and
  backed by captured evidence. A `GhostClient` SDK exposes `define()` and
  `operation(name, input)`; a browser-backed field reader implements it against
  a live target.
- **CLI.** `relic ghost define --file <spec>`, `relic ghost list`, `relic ghost
  call <name> --input k=v`.
- **Console.** A Ghost API view listing operations, their verified-call counts,
  and recent invocations with status and observed output.
- Export format v3 carries operations and invocations; round-trip verified.

### Added (earlier in this cycle)

- **Artifact generator (`@relic/artifact-generator`).** Generates an
  evidence-backed functional specification, an evidence report, and a Playwright
  regression suite. Nothing is presented as fact without support: the spec
  separates established rules from tentative ones, and the test suite asserts
  only behaviour marked safe to generate while emitting unconfirmed claims as
  skipped placeholders. Confirmed screens become navigation tests. Coverage is
  reported against discovered behaviour, never an assumed total. Generated tests
  execute against the target: a suite generated from a captured demo runs green
  under Playwright.
- **CLI.** `relic generate [spec|tests|evidence|all] --out <dir>`.
- **Console.** An Artifacts view that previews each generated artifact with its
  provenance.

### Added (earlier in this cycle)

- **Experiment engine (`@relic/experiment-engine`).** Hypotheses, read-only
  differential experiments, and evidence-backed inferences. A documented
  confidence heuristic reports a level and a score, always shown with its basis
  (reproductions, distinct inputs, contradictions, human confirmation); a single
  observation is never rated high, and any unresolved contradiction caps the
  level. Confidence strengthens across repeated runs. Human confirmation lifts a
  claim and is preserved across later runs. Only clean, confirmed or
  high-confidence claims are marked safe to generate. Experiments are read-only
  in this build: they vary a URL parameter and observe; mutating or destructive
  experiments are refused before any capture.
- **Read-only browser probe (`@relic/browser-runtime`).** A differential probe
  that applies a variation at the query-parameter level and projects a signal
  from the resulting page, capturing it as evidence.
- **CLI.** `relic hypothesis add/list`, `relic experiment run`, `relic claims
  list/show/confirm`.
- **Console.** A Claims view showing each inference with its confidence level and
  the basis broken out, its status, and its alternative explanations.

### Added (earlier in this cycle)

- **Local daemon (`@relic/daemon`).** A read-only Hono API over a project, bound
  to loopback and guarded by a per-project token, with a strict content-security
  policy. Evidence bytes are served as plain text so captured content never
  executes on Relic's origin.
- **Investigation console (`@relic/console`).** A React console served by the
  daemon: overview, behaviour graph, workflow, evidence browser with provenance
  and redaction highlighting, event timeline, and policy. Forensic design
  direction, light and dark.
- **Browser runtime (`@relic/browser-runtime`).** Controlled Chromium capture in
  an isolated context. Captures DOM, accessibility tree, screenshot, network
  exchanges, and console as redacted evidence; checks the exploration policy
  before every navigation; records an inspectable observation sequence.
  Exposed as `relic capture --target <id> --url <url...>`.
- **Behaviour graph (`@relic/behaviour-graph`).** Derives screens, controls, and
  transitions from the append-only observation log. Every node and edge carries
  its provenance, capture count, and observed-vs-confirmed status. The graph is a
  pure function of immutable observations.

### Added (earlier in this cycle)

- **Monorepo and toolchain.** pnpm workspaces with strict TypeScript (ESM).
  Node >=22 required, Node 24 recommended for a flagless `node:sqlite`.
- **Core (`@relic/core`).** ULID ids, canonical JSON, SHA-256 content hashing, a
  redaction pipeline that removes secrets and masks personal data, a
  schema-migration runner, a clock, and logging.
- **Domain (`@relic/domain`).** Zod aggregates for project, target, fingerprint,
  session, observation, and evidence.
- **Events (`@relic/events`).** A normalised event envelope and vocabulary.
- **Evidence store (`@relic/evidence-store`).** A content-addressed, write-once
  blob store; redaction runs before storage.
- **Policy (`@relic/policy`).** An authorisation declaration, a versioned
  exploration policy with conservative defaults, and a pure `decide()` evaluator
  where hard denials cannot be confirmed away.
- **Storage (`@relic/storage`).** A `node:sqlite` project store that enforces
  authorisation before any target work, plus deterministic, tamper-evident
  export and import.
- **CLI (`@relic/cli`).** The `relic` command: `init`, `auth declare`, `target
  add/list`, `policy show/set`, `session start/close`, `evidence
  record/list/verify`, `event list`, `export`, `import`, `verify`, and `doctor`.
  Human-readable output plus `--json`.
- **Baseframe workflow.** ProjScan, AgentLoopKit, AgentFlight, and VerisKit
  wired in, with `npm run baseframe:sync` for dependency updates.
- **CI and security baseline.** GitHub Actions running typecheck, lint, format,
  test, and build; Dependabot; and the security and engineering documentation.

### Notes

- Later phases (hypotheses and experiments, inference, artifact generation,
  Ghost API, autonomous exploration, API archaeology) are not built yet.
