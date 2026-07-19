# Relic — Product

Relic reconstructs software from behaviour. A user gives Relic authorised access to a running
application, API, or legacy system. Relic observes it, explores it within stated limits, runs
controlled experiments, and builds an evidence-backed model of how the software behaves. Every
conclusion keeps its provenance, confidence, and any contradictions.

**Promise:** Observe the behaviour. Reconstruct the system. Preserve the evidence.

## Who uses it

Engineers, analysts, and teams who need to understand a system they are authorised to work on but
whose behaviour is not fully documented: a legacy application before a rewrite, a third-party
system they own the contract to, an API without a spec. They value evidence over assertion and
distrust tools that present guesses as facts.

## What the investigation console is for

The console is where a user inspects what Relic has captured and concluded. In this build it covers
the evidence foundation:

- See a project's authorisation and exploration policy at a glance.
- Browse captured evidence with its kind, media type, redaction record, and content hash.
- Read the redacted content of any evidence object, shown as text, never executed.
- Follow the event history that records every change to the project.
- Confirm the integrity of stored evidence against its hashes.

Later phases add the behaviour graph, workflows, claims and their evidence, contradictions,
experiments, and generated artifacts. The console is designed to grow into that, so provenance and
confidence are first-class from the start.

## Design register

Product interface, not a marketing site. This is an instrument.

## Design direction

Relic should feel like a professional forensic and scientific instrument: a laboratory notebook
crossed with a flight-data recorder and a software-architecture workbench. Not a generic SaaS
dashboard.

Principles:

- **Calm and precise.** Restrained colour, clear typography, no decoration for its own sake.
- **Dense where density helps investigation.** Tables and detail panels over big empty cards.
- **Evidence-centric and inspectable.** A user can always get from a claim to the evidence behind
  it. Hashes, ids, and timestamps are shown in monospace and are meant to be read.
- **Uncertainty stays visible.** Redaction, integrity, and authorisation state are legible, never
  hidden behind a polished summary.
- **Fast and keyboard-friendly.** Accessible by default. Works in light and dark.

Avoid: gradients for mood, glassmorphism, decorative dashboards, fake activity feeds, gratuitous
cards and icons, indistinguishable grey text, animation without meaning, and "AI magic" language.

## Signals and their colour

- **Verified / intact** — a calm confirming tone (green).
- **Redacted** — a neutral, deliberate marker (amber), never alarming: redaction is the system
  working, not a fault.
- **Failed integrity / unauthorised** — a clear warning tone (red), reserved for genuine problems.

Colour is a signal, not a mood. A screen with nothing wrong is mostly ink on paper.
