# Threat model

This lists the threats Relic takes seriously and states, for each, whether the
current build addresses it or defers it. The build covers Phase 0 (engineering
foundation) and Phase 1 (evidence foundation). Capture, the behaviour graph,
experiments, inference, artifact generation, and the Ghost API are later phases
and are not built yet, so several threats below are honestly marked deferred.

"Addressed in this build" means code exists now and is tested. "Deferred" means
the control belongs to a phase that has not been built, and the entry records
the planned control so it is not forgotten.

## Credential and secret leakage into evidence

**Addressed in this build.** Evidence runs through a redaction pipeline in
`@relic/core` before it reaches the evidence store. The pipeline removes
Authorization headers, cookies, URL credentials, PEM private keys, JWTs, AWS
access keys, and password/secret key-value pairs, and it masks personal data.
Redaction runs before the bytes are written, so unredacted content is never
stored. A test corpus asserts that no known secret survives redaction. See
[DATA-HANDLING.md](DATA-HANDLING.md) for the rule catalogue.

## Tampered evidence or export bundles

**Addressed in this build.** Each evidence object is stored under its SHA-256
content hash in a write-once blob store, so a changed byte changes the address.
`relic verify` recomputes and compares every hash. Export bundles carry a
manifest hash that `relic import` verifies before accepting the bundle, so a
modified bundle is rejected.

## Poisoned or untrusted import bundles

**Addressed in this build.** Import schema-validates the bundle with the domain
Zod aggregates, verifies the manifest hash and per-object content hashes, and
writes the result to a new project directory. Relic never executes anything from
a bundle; it only reads and stores validated data. A bundle that fails
validation or hash verification is refused.

## Local exposure of the daemon or console

**Addressed by design; daemon in progress.** The intended control is a
loopback-only bind and a per-project token required on every request. This
build ships the CLI, which reads and writes local files under the current
user's permissions and opens no network listener. The daemon and web console
that would enforce the loopback and token controls are being built now. Until
they ship, treat the loopback-and-token protection as a design commitment, not a
delivered control.

## Cross-project evidence leakage

**Addressed in this build.** Each project is a self-contained directory with its
own SQLite database and its own evidence blob store. There is no shared global
store, so evidence from one project cannot appear in another. Authorisation is
declared and enforced per project.

## Prompt injection from target page content

**Deferred to Phase 2 (browser runtime).** When Relic captures live pages, page
content is attacker-controlled and must never be treated as instructions to
Relic. The rule for that phase: target content is data, never control. It must
not be able to alter Relic's instructions, its exploration policy, or any
decision the policy engine makes. Nothing in this build reads live target
content, so the exposure does not exist yet, but the control is written down now
so the capture phase inherits it.

## Browser escape, malicious pages, unsafe downloads, and SSRF

**Deferred to Phase 2 (browser runtime).** A capture browser that visits a
target can be attacked through a malicious page, a drive-by download, or a
request coaxed into reaching an internal address (SSRF). These need a sandboxed
browser, download controls tied to the exploration policy, and egress
restrictions. None of that is built, because no browser runtime is built. The
exploration policy already has a `allowFileDownloads` permission and rate and
depth budgets that the capture phase will enforce.

## Model-provider data exposure

**Deferred to the inference phase.** When Relic sends observations to a model to
infer behaviour, that data leaves the machine. The planned control is
redaction-before-model-call: the same redaction pipeline that guards storage
runs before any provider call, so raw secrets and personal data are never sent.
No model calls exist in this build.

## Generated automation performing unintended mutations

**Deferred to the Ghost API phase.** Generated automation that acts on a live
system could mutate or destroy data. The exploration policy already models this:
mutations and destructive actions are off by default, and sensitive categories
require confirmation. The `decide()` evaluator that enforces those limits exists
now (see [EXPLORATION-SAFETY.md](EXPLORATION-SAFETY.md)), but nothing in this
build acts on a live target, so there is no automation to constrain yet.

## Plugin supply chain

**Deferred.** Relic has no plugin system yet. When one exists, third-party code
becomes a supply-chain risk that needs provenance checks and a trust boundary.
There is nothing to defend today.

## Replay attacks

**Partially addressed.** Content addressing means identical evidence maps to one
address, so re-recording the same bytes does not create a second object and
tampering is detectable. This helps against naive replay of stored evidence.
Relic does not yet model an authenticated session or a live protocol, so replay
protection for live interaction is out of scope until the capture and daemon
phases define those flows.
