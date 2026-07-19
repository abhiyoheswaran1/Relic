# Relic

**Observe the behaviour. Reconstruct the system. Preserve the evidence.**

Relic reconstructs how software behaves from authorised, black-box observation.
You demonstrate a system from the outside, Relic records what it sees as
tamper-evident evidence, and later phases will turn that evidence into a model of
the system's behaviour. It works on authorised systems only, keeps everything
local, and redacts secrets before storing anything.

## Current status

Relic is early. This build delivers two phases:

- **Phase 0, the engineering foundation.** The monorepo, strict TypeScript, the
  toolchain, CI, and the Baseframe workflow.
- **Phase 1, the evidence foundation.** Authorisation, targets, sessions,
  content-addressed evidence with redaction, a versioned exploration policy and
  its decision evaluator, tamper-evident export/import, and the `relic` CLI.

Not built yet: live capture, the behaviour graph, experiments, inference,
artifact generation, and the Ghost API. A local daemon and web console are in
progress and not documented here. The threat model marks clearly which threats
this build addresses and which are deferred.

## Requirements

- Node **>=22** (Node **24** recommended). Relic uses the built-in `node:sqlite`,
  which requires Node 22 and is flagless on Node 24+. `.nvmrc` pins 24.
- **pnpm** (version from `package.json` `packageManager`).

## Quick start

```sh
pnpm install
pnpm build
```

Then walk a project through the CLI. The commands below use `-p ./demo` to keep
everything in one directory; `--json` is available on any command for
machine-readable output.

```sh
# Create a project.
relic -p ./demo init --name "Checkout service"

# Declare that you are authorised to analyse the target. --acknowledge is
# required and affirms you own or are authorised to analyse this system.
relic -p ./demo auth declare \
  --target-name "Checkout" \
  --owner "Acme Inc" \
  --authorised-by "Jane Diaz, VP Eng" \
  --environment staging \
  --acknowledge

# Register the target. `relic target add` prints the target id.
relic -p ./demo target add \
  --name "Checkout web" \
  --kind web-app \
  --environment staging \
  --base-url https://checkout.staging.example

# Start a demonstration session against that target id.
relic -p ./demo session start --target <target-id> --actor "Jane Diaz"

# Record evidence. Content is redacted before it is stored.
relic -p ./demo evidence record \
  --kind note \
  --media-type text/plain \
  --text "Adding an item redirects to /cart with a session cookie" \
  --session <session-id>

# Verify every evidence object against its stored hash.
relic -p ./demo verify

# Export the project as a portable, tamper-evident bundle.
relic -p ./demo export --out ./demo.bundle.json

# Import it elsewhere; the manifest and content hashes are verified on the way in.
relic import ./demo.bundle.json --out ./demo-copy
```

`relic doctor` reports the environment and project status, including whether
`node:sqlite` is available.

## How evidence integrity works

Each evidence object is stored under its SHA-256 content hash in a write-once
blob store at `evidence/ev/<shard>/<sha256>`. The address is the hash, so
identical content is stored once and any changed byte changes the address.
`relic verify` recomputes and compares every hash, and `relic export` writes a
manifest hash that `relic import` checks before accepting a bundle. A tampered
object or bundle is detected rather than silently trusted.

## How redaction works

Before any evidence is written, its content passes through a redaction pipeline
that removes secrets (Authorization headers, cookies, URL credentials, PEM
private keys, JWTs, AWS keys, and password/secret key-value pairs) and masks
personal data (emails keep only their domain; payment-card-shaped numbers keep
only the last four digits). Redaction runs before storage, so raw secrets never
reach disk. A test corpus asserts that no known secret survives.

## Verification

These all pass on this build:

```sh
pnpm typecheck
pnpm lint
pnpm format
pnpm test
pnpm build
veris verify   # independent verdict over types, unit tests, and lint
```

The test suite is Vitest with fast-check property tests, and includes a
redaction no-leak guarantee, canonical-JSON stability, and a full CLI journey
run as a child process.

## Documentation

- Security: [SECURITY.md](SECURITY.md),
  [docs/security/THREAT-MODEL.md](docs/security/THREAT-MODEL.md),
  [docs/security/DATA-HANDLING.md](docs/security/DATA-HANDLING.md),
  [docs/security/EXPLORATION-SAFETY.md](docs/security/EXPLORATION-SAFETY.md)
- Engineering: [docs/engineering/BASEFRAME-WORKFLOW.md](docs/engineering/BASEFRAME-WORKFLOW.md)
- Design, plans, and decisions: `docs/design/`, `docs/plans/`, `docs/decisions/`
- Contributing: [CONTRIBUTING.md](CONTRIBUTING.md)
