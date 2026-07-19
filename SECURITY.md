# Security

Relic handles evidence gathered from other people's systems. That evidence can
contain secrets and personal data, so security is part of the design rather
than a later concern. This document explains how to report a problem and what
the current build protects against.

## Reporting a vulnerability

Email **security@baseframelabs.example** with a description of the issue and, if
you can, steps to reproduce it.

> **Placeholder address.** `security@baseframelabs.example` is not a real inbox.
> Replace it with a monitored contact before Relic is used or distributed.

Please do not open a public issue for a security problem until it has been fixed
and a fix is available. We aim to acknowledge a report within a few working
days.

## Supported versions

Relic is pre-1.0 and under active development. Only the `0.x` line receives
fixes, and only the latest `0.x` is supported. Interfaces, storage formats, and
policy defaults may change between minor versions.

| Version | Supported |
| ------- | --------- |
| 0.x     | Yes       |
| < 0.x   | No        |

## Security posture

- **Local-first.** Relic runs on your machine. There is no telemetry, no
  account, and no outbound network by default. Project data lives in a portable
  directory you control.
- **Authorised targets only.** Relic will not work against a target until you
  declare authorisation for it (`relic auth declare ... --acknowledge`), and the
  project store enforces that declaration before any target work.
- **Redaction before storage.** Evidence passes through a redaction pipeline
  that removes secrets and masks personal data before any bytes are written to
  disk. Redaction runs before storage, not after.
- **Content-addressed, tamper-evident evidence.** Every evidence object is
  stored under its SHA-256 content hash in a write-once blob store. `relic
  verify` recomputes those hashes, and imports verify a manifest hash before
  accepting a bundle.
- **Loopback-bound, token-guarded daemon.** The local daemon and web console are
  in progress. As designed, the daemon binds to loopback only and requires a
  per-project token. Treat this as a stated design intent until the daemon
  ships.

For the full threat enumeration, including what this build does not yet address,
see [docs/security/THREAT-MODEL.md](docs/security/THREAT-MODEL.md).
