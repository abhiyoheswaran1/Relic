# Changelog

All notable changes to Relic are recorded here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and Relic uses
[Semantic Versioning](https://semver.org/spec/v2.0.0.html). While Relic is
pre-1.0, minor versions may include breaking changes.

## [Unreleased]

The engineering foundation (Phase 0), the evidence foundation (Phase 1), manual
web capture (Phase 2), and the behaviour graph (Phase 3).

### Added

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
