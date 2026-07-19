# Data handling

This describes what Relic stores, where it stores it, what it strips before
storing, and how long it keeps things. The short version: everything stays in a
local project directory, secrets and personal data are removed before any bytes
land on disk, and nothing leaves the machine unless you export it.

## What Relic stores and where

A Relic project is a single portable directory. Copy it, back it up, or move it
between machines as one unit. Inside:

- `relic.json` holds project metadata: name, id, and a snapshot used for
  integrity checks.
- `project.db` is a SQLite database (via the built-in `node:sqlite`) holding the
  project record, the authorisation declaration, targets, sessions, evidence
  metadata, the exploration policy, and the event history.
- `evidence/ev/<shard>/<sha256>` holds content-addressed, write-once evidence
  blobs.
  The file name is the SHA-256 of the stored (already redacted) content, and
  `<shard>` is the first two hex characters of that hash. Because the address is
  the content hash, identical content is stored once and any change to a byte
  changes the address.

There is no global or shared store. Each project directory is independent.

## Redaction rules

Redaction runs in `@relic/core` before evidence reaches the store, so raw
content is never written. The catalogue below is described at a high level; the
exact patterns live in `packages/core/src/redaction.ts`.

Secrets removed:

- HTTP `Authorization` header values (including `Bearer` and `Basic`).
- `Cookie` and `Set-Cookie` header values.
- Credentials embedded in URLs.
- PEM private key blocks (`-----BEGIN ... PRIVATE KEY-----`).
- JSON Web Tokens.
- AWS access key ids.
- Provider API tokens and password/secret key-value pairs (fields named like
  `password`, `secret`, `token`, `api_key`, `access_token`, `client_secret`).

Personal data masked:

- Email addresses, masked so the local part is replaced but the domain is kept
  (useful context without exposing the individual).
- Payment-card-shaped numbers, masked to the last four digits.

Each redaction is replaced with a labelled marker, and the evidence record keeps
a count of what was redacted so you can see that redaction happened without
seeing the removed content.

## Redaction runs before storage

This ordering is the guarantee. The evidence store never receives raw bytes: the
redaction pipeline transforms content first, the transformed bytes are hashed,
and the hash becomes the storage address. A test corpus of known secrets asserts
that none of them survive the pipeline, so a regression that let a secret through
would fail the test suite.

## Retention

Retention is policy-configurable per project, in the exploration policy:

- `rawEvidenceDays`: default **30**.
- `derivedArtifactDays`: default **365**.

Derived artifacts are a later-phase concept; the field and its default exist now
so the policy schema is stable. Changing these values is a policy edit (`relic
policy set`).

## No telemetry, no outbound network

Relic sends nothing anywhere on its own. There is no analytics, no crash
reporting, and no background sync. The only data that leaves a project directory
is what you deliberately export with `relic export`, and an export bundle is
built from already-redacted, content-addressed evidence.
