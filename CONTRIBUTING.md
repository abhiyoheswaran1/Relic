# Contributing

Thanks for working on Relic. This explains how to set up, the gate your change
must clear before review, and the conventions we follow.

## Setup

Use Node 24 (the version in `.nvmrc`) and pnpm.

```sh
nvm use            # reads .nvmrc → Node 24
pnpm install
pnpm build
```

Node 24 matters: Relic uses the built-in `node:sqlite`, which needs Node 22 and
is flagless on 24+.

## The verification gate

Before you ask for review, this must pass:

```sh
pnpm typecheck && pnpm lint && pnpm format && pnpm test && pnpm build
veris verify
```

`veris verify` is the independent verdict over types, unit tests, and lint. A red
or partial verdict is not success. Do not describe a change as done or verified
until the verdict is clean. CI runs the same steps on every push and pull
request, and dependency-update PRs go through it too.

## The Baseframe task loop

Substantial changes follow the Baseframe workflow, documented in full at
[docs/engineering/BASEFRAME-WORKFLOW.md](docs/engineering/BASEFRAME-WORKFLOW.md).
The order:

1. **ProjScan**: read repository state and risk.
2. **AgentLoopKit**: create or select the task contract.
3. **AgentFlight**: record the implementation session.
4. **VerisKit**: get the independent verdict.
5. **ProjScan review-gate**: clear the gate before review.

Keep changes scoped to the active task contract, and leave review evidence:
changed files, tests run, risks, and rollback notes.

## Commit style

Write imperative, specific commit subjects ("Add manifest-hash check to import",
not "fixes"). Keep the subject under about 70 characters and explain the why in
the body when it is not obvious. One logical change per commit.

## Prose and UI standards

- New user-facing prose (README, docs, CLI copy) must pass **stop-slop**: direct,
  specific, no filler, honest about limitations.
- New user-facing UI must pass **Impeccable** review before it ships.

## Decisions

Architectural and public-behaviour decisions are recorded as ADRs in
`docs/decisions/`. When you change architecture or public behaviour, add or
update an ADR in the same change.
