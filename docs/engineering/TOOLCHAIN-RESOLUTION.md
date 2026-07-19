# Toolchain resolution

Resolved at project bootstrap on 2026-07-19. Records the tools this repository depends on, the
versions found, and how each was verified. Re-check at the start of each substantial session with
`npm run baseframe:sync`.

## Environment

| Tool | Version |
| --- | --- |
| Node.js | 26.3.0 |
| npm | 11.16.0 |
| pnpm | 11.13.0 |
| git | 2.50.1 |

## Baseframe Labs developer tools

Source of truth: <https://www.baseframelabs.com/apps>. All are published to npm by
`abhiyoheswaran1`, and the versions listed on the apps page match the npm registry. TokenTrace is
excluded from this build by explicit instruction.

| Tool | npm package | Latest stable | Repository | Role in Relic |
| --- | --- | --- | --- | --- |
| ProjScan | `projscan` | 5.0.x | github.com/abhiyoheswaran1/projscan | Repository state, risk, and review gate |
| AgentLoopKit | `agentloopkit` | 1.2.x | github.com/abhiyoheswaran1/AgentLoopKit | Task contracts and the control plane |
| AgentFlight | `agentflight` | 0.16.x | github.com/abhiyoheswaran1/AgentFlight | Flight recording of implementation work |
| VerisKit | `veriskit` | 0.6.x | github.com/abhiyoheswaran1/veris | Independent verification verdict |
| TokenTrace | `tokentrace` | 0.21.x | — | Excluded from this build by instruction |

Versions are recorded as minor ranges here; the exact pinned versions live in the workspace
manifests and in the `baseframe:sync` report. Package versions are never hardcoded from any
prompt — they are resolved from the registry at bootstrap.

## Design and content tools

| Tool | Source | Version | Role |
| --- | --- | --- | --- |
| Impeccable | github.com/pbakaus/impeccable, docs at impeccable.style | 3.2.x | Design operating system for every user-facing interface |
| Stop Slop | installed Claude Code skill by Hardik Pandya | skill | Removes AI writing patterns from human-facing prose |
| Superpowers brainstorming | claude-plugins-official superpowers 6.1.1 | 6.1.1 | Design interrogation before implementation |

## Verification performed at bootstrap

- Confirmed each Baseframe package exists on npm and read its published version.
- Confirmed provenance by reading each package's `homepage` and `repository.url`, all pointing to
  the Baseframe Labs author and site.
- Confirmed Impeccable and Stop Slop are present as installed skills.

## Update policy

`npm run baseframe:sync` compares installed versions against the registry, updates safe development
dependencies, refuses unhandled major-version upgrades, and emits a machine-readable report.
Dependency automation proposes Baseframe updates through pull requests and never bypasses
verification.
