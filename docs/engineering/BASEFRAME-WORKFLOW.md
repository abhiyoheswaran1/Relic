# Baseframe workflow

Relic is built with the Baseframe Labs developer tools. This document is the
mandated reference for how they fit together: which tools, why each one, the
commands, where the evidence lands, and the order to run them. Follow it for any
substantial change.

## Installed tools

All four are published to npm by `abhiyoheswaran1`. TokenTrace is excluded from
this build by explicit instruction.

| Tool         | npm package    | Version | CLI          | Role in Relic                                   |
| ------------ | -------------- | ------- | ------------ | ----------------------------------------------- |
| ProjScan     | `projscan`     | 5.0.2   | `projscan`   | Repository state and risk; the review gate.     |
| AgentLoopKit | `agentloopkit` | 1.2.0   | `agentloop`  | Task contracts and the control plane.           |
| AgentFlight  | `agentflight`  | 0.16.1  | `agentflight`| Flight recording of implementation work.        |
| VerisKit     | `veriskit`     | 0.6.1   | `veris`      | Independent verification verdict.               |

Exact pinned versions live in `package.json` and in the `baseframe:sync` report.
Versions here are the resolved values at the time of writing; re-check with
`npm run baseframe:sync`.

## Why each tool

- **ProjScan** reads the repository and reports state and risk, and it runs the
  review gate that a change must clear before it is considered reviewable.
- **AgentLoopKit** holds the task contracts and acts as the control plane for a
  unit of work: what the task is, its acceptance criteria, and its gates.
- **AgentFlight** records the implementation as it happens, so a session leaves
  an auditable flight trace rather than an unexplained diff.
- **VerisKit** gives an independent verdict over types, unit tests, and lint. It
  is the outside check, separate from the tools that helped produce the work.
- **TokenTrace** is deliberately not part of this build.

## Commands

ProjScan:

```
projscan analyze       # repository state and risk
projscan doctor        # environment and setup checks
projscan understand    # structured read of the repo
projscan review-gate   # the gate a change must pass to be reviewable
projscan passport      # provenance/summary artifact
```

AgentLoopKit (CLI `agentloop`):

```
agentloop init         # set up the control plane in the repo
agentloop create-task  # create a task contract
agentloop verify       # run configured verification for the active task
agentloop ready        # read-only readiness gate
agentloop check-gates  # quick evidence gate
agentloop ship         # score evidence and write a ship report
```

AgentFlight:

```
agentflight init       # set up flight recording
agentflight start      # start recording a session
agentflight snapshot   # capture a point-in-time snapshot
agentflight verify     # verify the recording
agentflight report     # produce a session report
agentflight finalize   # finalize the recording
agentflight finish     # close out the session
```

VerisKit (CLI `veris`):

```
veris init             # set up VerisKit config
veris verify           # produce the independent verdict
veris doctor           # environment checks
veris report           # write the verdict report
```

Dependency sync:

```
npm run baseframe:sync # compare installed vs npm-latest and report
```

`baseframe:sync` applies safe patch and minor updates with `--apply`, refuses
major upgrades without `--allow-major`, and writes `baseframe-sync-report.json`.

## Generated artifacts

Each tool writes to its own directory:

- `.agentloop/`: AgentLoopKit state, task contracts, policies, and runs.
- `.agentflight/`: AgentFlight recordings and reports.
- `.veris/`: VerisKit config, cache, and reports.

**Committed** (the durable, reviewable configuration and guidance):

- `AGENTS.md`, `AGENTLOOP.md`
- `agentloop.config.json`
- `.veris/config.json`
- `.agentflight/config.json`

**Gitignored** (runtime evidence, regenerated per session):

- `.agentflight/`
- `.agentloop/runs/`
- `.veris/cache/`
- `.projscan/cache/`
- `baseframe-sync-report.json`

The committed files describe how work is done; the ignored files are the
evidence of a particular run and do not belong in product diffs.

## Update policy

Two paths keep the tools current, and neither may skip verification:

- `npm run baseframe:sync` handles safe patch and minor updates locally and
  refuses majors without an explicit `--allow-major`.
- Dependabot opens grouped update PRs (see `.github/dependabot.yml`), which run
  through CI like any other change.

Dependency automation never bypasses CI verification. A dependency PR is merged
only after CI is green.

## Failure policy

A failed VerisKit verdict is not success. A `partial` result is not success
either. If `veris verify` does not return a clean verdict, the work is not done,
regardless of how the other tools report. Do not describe a change as complete
or verified while the independent verdict is red or partial.

## The task loop

Run the tools in this order for a unit of work:

1. **ProjScan**: read repository state and risk before starting.
2. **AgentLoopKit**: create or select the task contract and its gates.
3. **AgentFlight**: record the implementation session.
4. **VerisKit**: get the independent verdict over types, unit tests, and lint.
5. **ProjScan review-gate**: clear the gate before review.

Keep changes scoped to the active task contract, and produce review evidence
(changed files, tests run, risks, rollback notes) at the end.

## Troubleshooting

- **A tool is not found.** Run through pnpm/npx or check that the dev
  dependencies are installed (`pnpm install`).
- **Versions look stale.** Run `npm run baseframe:sync` to compare against the
  registry and see the report.
- **VerisKit reports partial.** Read the report under `.veris/`, fix the failing
  dimension, and re-run `veris verify`. Do not proceed on a partial result.
- **Unsure which task is active.** Use `agentloop status` and `agentloop task
  list` to inspect contracts without changing state.
