#!/usr/bin/env node
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join as joinPath } from 'node:path';
import { createRequire } from 'node:module';
import { Command } from 'commander';
import { createId } from '@relic/core';
import { RELIC_VERSION, ProjectStore, exportProject, importProject } from '@relic/storage';
import { REQUIRED_ACKNOWLEDGEMENT, policyToYaml, applyPolicyYaml } from '@relic/policy';
import { emit, fail, table, type OutputOptions } from './render.js';
import { openProject, resolveProjectDir } from './context.js';

const program = new Command();

program
  .name('relic')
  .description(
    'Relic reconstructs software from behaviour. Observe. Reconstruct. Preserve the evidence.',
  )
  .version(RELIC_VERSION, '-V, --version')
  .option('-p, --project <dir>', 'project directory', '.')
  .option('--json', 'emit machine-readable JSON', false);

function out(): OutputOptions {
  return { json: Boolean(program.opts().json) };
}
function projectDir(): string {
  return resolveProjectDir(program.opts().project as string | undefined);
}
function withStore<T>(fn: (store: ProjectStore) => T): T {
  const store = openProject(projectDir());
  try {
    return fn(store);
  } finally {
    store.close();
  }
}

// ---- init ----
program
  .command('init')
  .description('create a new Relic project in the project directory')
  .requiredOption('--name <name>', 'project name')
  .option('--description <text>', 'project description')
  .action((opts: { name: string; description?: string }) => {
    try {
      const store = ProjectStore.create(projectDir(), {
        name: opts.name,
        ...(opts.description !== undefined ? { description: opts.description } : {}),
      });
      const project = store.getProject();
      store.close();
      emit(
        out(),
        { ok: true, project },
        (d) => `Created project ${d.project.name} (${d.project.id})\nDirectory: ${projectDir()}`,
      );
    } catch (error) {
      fail(out(), error);
    }
  });

// ---- auth declare ----
program
  .command('auth')
  .description('declare authorisation to analyse a target')
  .command('declare')
  .requiredOption('--target-name <name>', 'name of the authorised target')
  .requiredOption('--owner <owner>', 'who owns the target system')
  .requiredOption('--authorised-by <who>', 'who authorised this analysis')
  .requiredOption('--environment <env>', 'local | staging | production | other')
  .option('--scope-notes <text>', 'notes on the scope of authorisation')
  .option(
    '--acknowledge',
    'affirm that you own or are authorised to analyse this system (required)',
    false,
  )
  .action(
    (opts: {
      targetName: string;
      owner: string;
      authorisedBy: string;
      environment: string;
      scopeNotes?: string;
      acknowledge: boolean;
    }) => {
      try {
        if (!opts.acknowledge) {
          fail(out(), new Error(`Pass --acknowledge to affirm: "${REQUIRED_ACKNOWLEDGEMENT}"`));
        }
        const declaration = withStore((store) =>
          store.declareAuthorisation({
            targetName: opts.targetName,
            owner: opts.owner,
            authorisedBy: opts.authorisedBy,
            environment: opts.environment as 'local' | 'staging' | 'production' | 'other',
            acknowledgement: REQUIRED_ACKNOWLEDGEMENT,
            ...(opts.scopeNotes !== undefined ? { scopeNotes: opts.scopeNotes } : {}),
          }),
        );
        emit(
          out(),
          { ok: true, declaration },
          (d) =>
            `Authorisation declared for "${d.declaration.targetName}" by ${d.declaration.authorisedBy}`,
        );
      } catch (error) {
        fail(out(), error);
      }
    },
  );

// ---- target add ----
const target = program.command('target').description('manage the authorised target');
target
  .command('add')
  .requiredOption('--name <name>', 'target name')
  .requiredOption('--kind <kind>', 'web-app | http-api | imported-bundle')
  .requiredOption('--environment <env>', 'local | staging | production | other')
  .option('--base-url <url>', 'base URL for web-app or http-api targets')
  .option('--description <text>', 'target description')
  .action(
    (opts: {
      name: string;
      kind: string;
      environment: string;
      baseUrl?: string;
      description?: string;
    }) => {
      try {
        const added = withStore((store) =>
          store.addTarget({
            name: opts.name,
            kind: opts.kind as 'web-app' | 'http-api' | 'imported-bundle',
            environment: opts.environment as 'local' | 'staging' | 'production' | 'other',
            ...(opts.baseUrl !== undefined ? { baseUrl: opts.baseUrl } : {}),
            ...(opts.description !== undefined ? { description: opts.description } : {}),
          }),
        );
        emit(
          out(),
          { ok: true, target: added },
          (d) => `Added ${d.target.kind} target "${d.target.name}" (${d.target.id})`,
        );
      } catch (error) {
        fail(out(), error);
      }
    },
  );
target.command('list').action(() => {
  try {
    const targets = withStore((store) => store.listTargets());
    emit(out(), { ok: true, targets }, (d) =>
      d.targets.length === 0
        ? 'No targets yet.'
        : table([
            ['ID', 'NAME', 'KIND', 'ENV'],
            ...d.targets.map((t) => [t.id, t.name, t.kind, t.environment]),
          ]),
    );
  } catch (error) {
    fail(out(), error);
  }
});

// ---- policy ----
const policy = program.command('policy').description('view and edit the exploration policy');
policy.command('show').action(() => {
  try {
    const value = withStore((store) => store.getPolicy());
    emit(out(), value, () => policyToYaml(value));
  } catch (error) {
    fail(out(), error);
  }
});
policy
  .command('set')
  .description('apply an edited policy document from a YAML file')
  .requiredOption('--file <path>', 'path to an edited policy YAML file')
  .action((opts: { file: string }) => {
    try {
      const updated = withStore((store) => {
        const current = store.getPolicy();
        const next = applyPolicyYaml(
          current,
          readFileSync(opts.file, 'utf-8'),
          new Date().toISOString(),
        );
        return store.updatePolicy(next);
      });
      emit(out(), { ok: true, policy: updated }, () => `Policy updated (mode: ${updated.mode}).`);
    } catch (error) {
      fail(out(), error);
    }
  });

// ---- session ----
const session = program.command('session').description('manage demonstration sessions');
session
  .command('start')
  .requiredOption('--target <id>', 'target id')
  .requiredOption('--actor <name>', 'who is demonstrating')
  .option('--kind <kind>', 'manual-demonstration | import | exploration', 'manual-demonstration')
  .option('--note <text>', 'session note')
  .action((opts: { target: string; actor: string; kind: string; note?: string }) => {
    try {
      const started = withStore((store) =>
        store.startSession({
          targetId: opts.target,
          actor: opts.actor,
          kind: opts.kind as 'manual-demonstration' | 'import' | 'exploration',
          ...(opts.note !== undefined ? { note: opts.note } : {}),
        }),
      );
      emit(out(), { ok: true, session: started }, (d) => `Session ${d.session.id} started.`);
    } catch (error) {
      fail(out(), error);
    }
  });
session
  .command('close')
  .argument('<id>', 'session id')
  .action((id: string) => {
    try {
      const closed = withStore((store) => store.closeSession(id));
      emit(out(), { ok: true, session: closed }, (d) => `Session ${d.session.id} closed.`);
    } catch (error) {
      fail(out(), error);
    }
  });

// ---- evidence ----
const evidence = program.command('evidence').description('record and inspect evidence');
evidence
  .command('record')
  .requiredOption('--kind <kind>', 'evidence kind, e.g. http-exchange, dom-snapshot, note')
  .requiredOption('--media-type <type>', 'IANA media type of the content')
  .option('--file <path>', 'read content from a file')
  .option('--text <text>', 'inline text content')
  .option('--session <id>', 'session this evidence belongs to')
  .option('--source <text>', 'source label, e.g. a URL or step')
  .action(
    (opts: {
      kind: string;
      mediaType: string;
      file?: string;
      text?: string;
      session?: string;
      source?: string;
    }) => {
      try {
        if (!opts.file && opts.text === undefined)
          fail(out(), new Error('Provide --file or --text'));
        const content: Uint8Array | string = opts.file
          ? new Uint8Array(readFileSync(opts.file))
          : opts.text!;
        const result = withStore((store) =>
          store.recordEvidence({
            kind: opts.kind as never,
            mediaType: opts.mediaType,
            content,
            ...(opts.session !== undefined ? { sessionId: opts.session } : {}),
            ...(opts.source !== undefined ? { source: opts.source } : {}),
          }),
        );
        emit(out(), { ok: true, ...result }, (d) => {
          const redactions = d.evidence.redaction.reduce((n, f) => n + f.count, 0);
          return `Recorded evidence ${d.evidence.id}\n  hash: ${d.evidence.contentHash}\n  redactions: ${redactions}${d.alreadyExisted ? '\n  (identical bytes already stored)' : ''}`;
        });
      } catch (error) {
        fail(out(), error);
      }
    },
  );
evidence.command('list').action(() => {
  try {
    const items = withStore((store) => store.listEvidence());
    emit(out(), { ok: true, evidence: items }, (d) =>
      d.evidence.length === 0
        ? 'No evidence yet.'
        : table([
            ['ID', 'KIND', 'MEDIA', 'REDACTIONS', 'HASH'],
            ...d.evidence.map((e) => [
              e.id,
              e.kind,
              e.mediaType,
              String(e.redaction.reduce((n, f) => n + f.count, 0)),
              `${e.contentHash.slice(0, 12)}…`,
            ]),
          ]),
    );
  } catch (error) {
    fail(out(), error);
  }
});
evidence
  .command('verify')
  .description('verify evidence integrity against stored hashes')
  .argument('[id]', 'a specific evidence id; omit to verify all')
  .action((id: string | undefined) => {
    try {
      const report = withStore((store) => {
        const ids = id ? [id] : store.listEvidence().map((e) => e.id);
        const results = ids.map((eid) => store.verifyEvidence(eid));
        return { checked: results.length, failed: results.filter((r) => !r.ok), results };
      });
      const ok = report.failed.length === 0;
      emit({ json: out().json }, { ok, ...report }, (d) =>
        d.ok
          ? `Verified ${d.checked} evidence object(s): all intact.`
          : `FAILED: ${d.failed.length}/${d.checked} evidence object(s) failed integrity.`,
      );
      if (!ok) process.exit(1);
    } catch (error) {
      fail(out(), error);
    }
  });

// ---- event list ----
program
  .command('event')
  .description('inspect the project event history')
  .command('list')
  .action(() => {
    try {
      const events = withStore((store) => store.listEvents());
      emit(out(), { ok: true, events }, (d) =>
        d.events.length === 0
          ? 'No events yet.'
          : table([
              ['TIME', 'TYPE', 'ACTOR'],
              ...d.events.map((e) => [e.timestamp, e.type, e.actor]),
            ]),
      );
    } catch (error) {
      fail(out(), error);
    }
  });

// ---- capture (Phase 2: manual web capture) ----
program
  .command('capture')
  .description('open an authorised web target and capture pages as evidence')
  .requiredOption('--target <id>', 'target id to capture')
  .requiredOption('--url <url...>', 'one or more URLs to capture in sequence')
  .option('--actor <name>', 'who is demonstrating', 'user')
  .option('--headed', 'run the browser with a visible window', false)
  .action(async (opts: { target: string; url: string[]; actor: string; headed: boolean }) => {
    const store = openProject(projectDir());
    try {
      const { WebCaptureRunner, chromiumAvailable } = await import('@relic/browser-runtime');
      if (!chromiumAvailable()) {
        fail(out(), new Error('Chromium is not installed. Run "npx playwright install chromium".'));
      }
      const runner = await WebCaptureRunner.start(store, {
        targetId: opts.target,
        actor: opts.actor,
        headed: opts.headed,
      });
      try {
        const results = await runner.captureSequence(opts.url);
        emit(out(), { ok: true, session: runner.sessionIdentifier, results }, (d) =>
          [
            `Captured ${d.results.length} page(s) in session ${d.session}:`,
            ...d.results.map((r) => {
              const redactions = r.artifacts.reduce((n, a) => n + a.redactions, 0);
              return `  ${r.title || '(untitled)'} — ${r.artifacts.length} artifacts, ${redactions} redactions\n    ${r.url}`;
            }),
          ].join('\n'),
        );
      } finally {
        await runner.close();
      }
    } catch (error) {
      fail(out(), error);
    } finally {
      store.close();
    }
  });

// ---- hypotheses & experiments (Phase 4) ----
const hypothesis = program.command('hypothesis').description('pose questions about behaviour');
hypothesis
  .command('add')
  .requiredOption('--question <text>', 'the question to answer')
  .requiredOption('--variable <name>', 'the variable an experiment will change')
  .requiredOption('--outcome <name>', 'the outcome it may affect')
  .option('--statement <text>', 'the proposed answer', '')
  .action((opts: { question: string; variable: string; outcome: string; statement: string }) => {
    try {
      const created = withStore((store) => {
        const now = new Date().toISOString();
        return store.saveHypothesis({
          id: createId('hypothesis'),
          schemaVersion: 1,
          projectId: store.getProject().id,
          question: opts.question,
          statement: opts.statement || `${opts.variable} controls ${opts.outcome}`,
          variable: opts.variable,
          outcome: opts.outcome,
          status: 'open',
          createdAt: now,
          updatedAt: now,
        });
      });
      emit(
        out(),
        { ok: true, hypothesis: created },
        (d) => `Hypothesis ${d.hypothesis.id}: ${d.hypothesis.question}`,
      );
    } catch (error) {
      fail(out(), error);
    }
  });
hypothesis.command('list').action(() => {
  try {
    const items = withStore((store) => store.listHypotheses());
    emit(out(), { ok: true, hypotheses: items }, (d) =>
      d.hypotheses.length === 0
        ? 'No hypotheses yet.'
        : table([
            ['ID', 'STATUS', 'QUESTION'],
            ...d.hypotheses.map((h) => [h.id, h.status, h.question]),
          ]),
    );
  } catch (error) {
    fail(out(), error);
  }
});

const experiment = program
  .command('experiment')
  .description('test hypotheses with read-only differential capture');
experiment
  .command('run')
  .description('run a read-only differential experiment against an authorised target')
  .requiredOption('--hypothesis <id>', 'hypothesis id')
  .requiredOption('--target <id>', 'target id (must have a base URL)')
  .requiredOption('--parameter <name>', 'query parameter to vary')
  .requiredOption('--values <value...>', 'two or more values to try')
  .option('--selector <css>', 'CSS selector to project the signal from', 'body')
  .option('--reproductions <n>', 'repeats per value to check consistency', '3')
  .option('--path <path>', 'path appended to the target base URL', '/')
  .action(
    async (opts: {
      hypothesis: string;
      target: string;
      parameter: string;
      values: string[];
      selector: string;
      reproductions: string;
      path: string;
    }) => {
      const store = openProject(projectDir());
      try {
        if (opts.values.length < 2) fail(out(), new Error('Provide at least two --values'));
        const hyp = store.getHypothesis(opts.hypothesis);
        const target = store.getTarget(opts.target);
        if (!target.baseUrl) fail(out(), new Error('Target has no base URL to probe'));

        const { createBrowserProbe, chromiumAvailable } = await import('@relic/browser-runtime');
        const { runExperiment } = await import('@relic/experiment-engine');
        if (!chromiumAvailable()) {
          fail(
            out(),
            new Error('Chromium is not installed. Run "npx playwright install chromium".'),
          );
        }

        const now = new Date().toISOString();
        const experimentRecord = store.saveExperiment({
          id: createId('experiment'),
          schemaVersion: 1,
          projectId: store.getProject().id,
          hypothesisId: hyp.id,
          question: hyp.question,
          safety: 'read-only',
          variable: opts.parameter,
          variations: opts.values,
          controlledVariables: {},
          budget: { reproductions: Number(opts.reproductions) },
          createdAt: now,
          updatedAt: now,
        });

        const session = store.startSession({
          targetId: target.id,
          kind: 'exploration',
          actor: 'experiment',
        });
        const baseUrl = new URL(opts.path, target.baseUrl).toString();
        const probe = await createBrowserProbe(
          store,
          store.getPolicy(),
          {
            baseUrl,
            parameter: opts.parameter,
            signalSelector: opts.selector,
            sessionId: session.id,
          },
          opts.values,
        );
        try {
          const result = await runExperiment(store, experimentRecord, { probe: probe.probe });
          const inference = store.getInference(result.inferenceId);
          emit(out(), { ok: true, run: result.run, inference }, (d) =>
            [
              `Experiment complete: ${d.run.differsAcrossVariations ? 'effect observed' : 'no effect observed'}` +
                `${d.run.contradictions > 0 ? ` (${d.run.contradictions} noisy variation(s))` : ''}`,
              `  ${d.run.interpretation}`,
              `  claim: ${d.inference.claim}`,
              `  confidence: ${d.inference.confidence.level} (${d.inference.confidence.score}) — ` +
                `${d.inference.confidence.basis.successfulReproductions} reproductions, ` +
                `${d.inference.confidence.basis.distinctInputs} inputs, ` +
                `${d.inference.confidence.basis.contradictions} contradictions`,
              `  status: ${d.inference.status}, safe to generate: ${d.inference.safeToGenerate}`,
              `  inference id: ${d.inference.id}`,
            ].join('\n'),
          );
        } finally {
          await probe.close();
          store.closeSession(session.id);
        }
      } catch (error) {
        fail(out(), error);
      } finally {
        store.close();
      }
    },
  );

const claims = program.command('claims').description('inspect inferences and their evidence');
claims.command('list').action(() => {
  try {
    const items = withStore((store) => store.listInferences());
    emit(out(), { ok: true, inferences: items }, (d) =>
      d.inferences.length === 0
        ? 'No claims yet. Run an experiment first.'
        : table([
            ['ID', 'STATUS', 'CONF', 'SAFE', 'CLAIM'],
            ...d.inferences.map((i) => [
              i.id,
              i.status,
              `${i.confidence.level}/${i.confidence.score}`,
              i.safeToGenerate ? 'yes' : 'no',
              i.claim,
            ]),
          ]),
    );
  } catch (error) {
    fail(out(), error);
  }
});
claims
  .command('show')
  .argument('<id>', 'inference id')
  .action((id: string) => {
    try {
      const inference = withStore((store) => store.getInference(id));
      emit(out(), { ok: true, inference }, (d) =>
        [
          `Claim: ${d.inference.claim}`,
          `Status: ${d.inference.status}  Confidence: ${d.inference.confidence.level} (${d.inference.confidence.score})`,
          `Basis: ${d.inference.confidence.basis.successfulReproductions} reproductions, ` +
            `${d.inference.confidence.basis.distinctInputs} distinct inputs, ` +
            `${d.inference.confidence.basis.contradictions} contradictions, ` +
            `human-confirmed: ${d.inference.confidence.basis.humanConfirmed}`,
          `Experiments: ${d.inference.experimentCount}  Safe to generate: ${d.inference.safeToGenerate}`,
          `Supporting evidence: ${d.inference.supportingEvidence.length}  Contradicting: ${d.inference.contradictingEvidence.length}`,
          `Alternative explanations:`,
          ...d.inference.alternativeExplanations.map((a) => `  - ${a}`),
        ].join('\n'),
      );
    } catch (error) {
      fail(out(), error);
    }
  });
claims
  .command('confirm')
  .description('affirm or reject a claim as a human')
  .argument('<id>', 'inference id')
  .option('--reject', 'reject instead of affirm', false)
  .action(async (id: string, opts: { reject: boolean }) => {
    const store = openProject(projectDir());
    try {
      const { confirmInference } = await import('@relic/experiment-engine');
      const inference = confirmInference(store, id, !opts.reject);
      emit(
        out(),
        { ok: true, inference },
        (d) =>
          `Claim ${opts.reject ? 'rejected' : 'confirmed'}: now ${d.inference.status} ` +
          `(${d.inference.confidence.level}), safe to generate: ${d.inference.safeToGenerate}`,
      );
    } catch (error) {
      fail(out(), error);
    } finally {
      store.close();
    }
  });

// ---- generate (Phase 5: artifact generation) ----
program
  .command('generate')
  .description('generate evidence-backed artifacts (spec, evidence report, regression tests)')
  .argument('[what]', 'spec | tests | evidence | all', 'all')
  .requiredOption('--out <dir>', 'output directory for generated artifacts')
  .action(async (what: string, opts: { out: string }) => {
    const store = openProject(projectDir());
    try {
      const gen = await import('@relic/artifact-generator');
      const chosen =
        what === 'spec'
          ? [gen.generateFunctionalSpec(store)]
          : what === 'tests'
            ? [gen.generatePlaywrightSuite(store)]
            : what === 'evidence'
              ? [gen.generateEvidenceReport(store)]
              : gen.generateAll(store);

      mkdirSync(opts.out, { recursive: true });
      const written = chosen.map((artifact) => {
        const path = joinPath(opts.out, artifact.path);
        writeFileSync(path, artifact.content);
        return { path, ...artifact.provenance };
      });
      emit(out(), { ok: true, written }, (d) =>
        [
          `Generated ${d.written.length} artifact(s) into ${opts.out}:`,
          ...d.written.map(
            (w) =>
              `  ${w.path} — ${w.generator}: ${w.claims} claim(s), ${w.confirmedClaims} confirmed, ` +
              `${w.evidenceReferenced} evidence referenced`,
          ),
          '',
          'Generated artifacts draw only from evidence. Unconfirmed claims are labelled, not asserted.',
        ].join('\n'),
      );
    } catch (error) {
      fail(out(), error);
    } finally {
      store.close();
    }
  });

// ---- api (Phase 8: API archaeology) ----
const apiCmd = program
  .command('api')
  .description('reconstruct an HTTP API contract from read-only probes');
apiCmd
  .command('probe')
  .description('probe authorised API endpoints (GET only) and reconstruct their contract')
  .requiredOption('--target <id>', 'http-api target id')
  .requiredOption('--path <path...>', 'one or more paths to probe, e.g. /users /users/1')
  .action(async (opts: { target: string; path: string[] }) => {
    const store = openProject(projectDir());
    try {
      const target = store.getTarget(opts.target);
      if (!target.baseUrl) fail(out(), new Error('Target has no base URL'));
      const { probe, recordProbe } = await import('@relic/api-adapter');
      const session = store.startSession({
        targetId: target.id,
        kind: 'exploration',
        actor: 'api-prober',
      });
      try {
        const probed: { path: string; status: number; endpoint: string }[] = [];
        for (const path of opts.path) {
          const result = await probe(store, target.baseUrl!, path, { sessionId: session.id });
          const endpoint = recordProbe(store, target.id, result);
          probed.push({ path, status: result.status, endpoint: endpoint.pathTemplate });
        }
        emit(out(), { ok: true, probed, endpoints: store.listApiEndpoints() }, (d) =>
          [
            `Probed ${d.probed.length} path(s):`,
            ...d.probed.map((p) => `  ${p.status} ${p.path} -> ${p.endpoint}`),
            `Reconstructed ${d.endpoints.length} endpoint(s).`,
          ].join('\n'),
        );
      } finally {
        store.closeSession(session.id);
      }
    } catch (error) {
      fail(out(), error);
    } finally {
      store.close();
    }
  });
apiCmd
  .command('openapi')
  .description('generate a candidate OpenAPI document from reconstructed endpoints')
  .requiredOption('--target <id>', 'http-api target id')
  .requiredOption('--out <file>', 'output path for the OpenAPI JSON')
  .action(async (opts: { target: string; out: string }) => {
    try {
      const { generateOpenApi } = await import('@relic/api-adapter');
      const doc = withStore((store) => generateOpenApi(store, opts.target));
      writeFileSync(opts.out, `${JSON.stringify(doc, null, 2)}\n`);
      emit(
        out(),
        { ok: true, out: opts.out, endpoints: doc['x-relic'] },
        (d) => `Wrote candidate OpenAPI to ${d.out} (${JSON.stringify(d.endpoints)}).`,
      );
    } catch (error) {
      fail(out(), error);
    }
  });
apiCmd.command('list').action(() => {
  try {
    const endpoints = withStore((store) => store.listApiEndpoints());
    emit(out(), { ok: true, endpoints }, (d) =>
      d.endpoints.length === 0
        ? 'No API endpoints reconstructed yet.'
        : table([
            ['METHOD', 'PATH', 'STATUSES', 'OBS', 'SIGNALS'],
            ...d.endpoints.map((e) => [
              e.method,
              e.pathTemplate,
              e.responses.map((r) => r.status).join(','),
              String(e.observationCount),
              [e.signals.pagination ? 'pagination' : '', e.signals.rateLimit ? 'rate-limit' : '']
                .filter(Boolean)
                .join(' ') || '-',
            ]),
          ]),
    );
  } catch (error) {
    fail(out(), error);
  }
});

// ---- explore (Phase 7: autonomous bounded exploration) ----
program
  .command('explore')
  .description('autonomously explore an authorised target within policy limits (read-only)')
  .requiredOption('--target <id>', 'target id to explore')
  .option('--seed <url...>', 'seed URL(s); defaults to the target base URL')
  .option('--actor <name>', 'actor label', 'explorer')
  .action(async (opts: { target: string; seed?: string[]; actor: string }) => {
    const store = openProject(projectDir());
    try {
      const target = store.getTarget(opts.target);
      if (!target.baseUrl) fail(out(), new Error('Target has no base URL to explore'));
      const seedUrls = opts.seed && opts.seed.length > 0 ? opts.seed : [target.baseUrl!];

      const { createBrowserExploreStep, chromiumAvailable } =
        await import('@relic/browser-runtime');
      const { explore } = await import('@relic/exploration');
      if (!chromiumAvailable()) {
        fail(out(), new Error('Chromium is not installed. Run "npx playwright install chromium".'));
      }
      const stepper = await createBrowserExploreStep(store, target.id, { actor: opts.actor });
      try {
        const run = await explore(store, target, {
          seedUrls,
          step: (url) => stepper.step(url),
          sessionId: stepper.sessionId,
        });
        emit(out(), { ok: true, run }, (d) =>
          [
            `Exploration complete (${d.run.stopReason}):`,
            `  pages visited: ${d.run.stats.pagesVisited}`,
            `  links seen: ${d.run.stats.linksSeen} (external skipped: ${d.run.stats.externalSkipped})`,
            `  actions queued for approval: ${d.run.stats.actionsQueued}`,
            ...d.run.queuedActions.map((q) => `    [${q.category}] ${q.label} — ${q.url}`),
            `  visited routes:`,
            ...d.run.visitedRoutes.map((r) => `    ${r}`),
          ].join('\n'),
        );
      } finally {
        await stepper.close();
      }
    } catch (error) {
      fail(out(), error);
    } finally {
      store.close();
    }
  });

// ---- ghost (Phase 6: Ghost API) ----
const ghost = program
  .command('ghost')
  .description('define and call semantic operations (Ghost API)');
ghost
  .command('define')
  .description('define a read-only semantic operation from a JSON spec file')
  .requiredOption('--file <path>', 'path to an operation spec JSON file')
  .action((opts: { file: string }) => {
    try {
      const spec = JSON.parse(readFileSync(opts.file, 'utf-8')) as {
        targetId: string;
        name: string;
        description: string;
        urlTemplate: string;
        input: { name: string; in: 'query' | 'path'; required: boolean }[];
        output: { name: string; selector: string; required: boolean }[];
        preconditions?: string[];
        knownFailureStates?: string[];
        requireAllFields?: boolean;
      };
      const created = withStore((store) => {
        const now = new Date().toISOString();
        return store.saveOperation({
          id: createId('operation'),
          schemaVersion: 1,
          projectId: store.getProject().id,
          targetId: spec.targetId,
          name: spec.name,
          description: spec.description,
          kind: 'read',
          urlTemplate: spec.urlTemplate,
          input: spec.input,
          output: spec.output,
          preconditions: spec.preconditions ?? [],
          sideEffects: 'none',
          idempotent: true,
          verification: { requireAllFields: spec.requireAllFields ?? true },
          knownFailureStates: spec.knownFailureStates ?? [],
          verifiedInvocations: 0,
          createdAt: now,
          updatedAt: now,
        });
      });
      emit(
        out(),
        { ok: true, operation: created },
        (d) => `Defined operation "${d.operation.name}" (${d.operation.id})`,
      );
    } catch (error) {
      fail(out(), error);
    }
  });
ghost.command('list').action(() => {
  try {
    const ops = withStore((store) => store.listOperations());
    emit(out(), { ok: true, operations: ops }, (d) =>
      d.operations.length === 0
        ? 'No operations defined yet.'
        : table([
            ['NAME', 'VERIFIED', 'URL TEMPLATE'],
            ...d.operations.map((o) => [o.name, String(o.verifiedInvocations), o.urlTemplate]),
          ]),
    );
  } catch (error) {
    fail(out(), error);
  }
});
ghost
  .command('call')
  .description('call a semantic operation by name and verify the outcome')
  .argument('<name>', 'operation name')
  .option('--input <pair...>', 'input as key=value pairs')
  .action(async (name: string, opts: { input?: string[] }) => {
    const store = openProject(projectDir());
    try {
      const input: Record<string, string> = {};
      for (const pair of opts.input ?? []) {
        const eq = pair.indexOf('=');
        if (eq === -1) fail(out(), new Error(`Invalid --input "${pair}"; use key=value`));
        input[pair.slice(0, eq)] = pair.slice(eq + 1);
      }
      const { createBrowserFieldReader, chromiumAvailable } =
        await import('@relic/browser-runtime');
      const { GhostClient } = await import('@relic/ghost-api');
      if (!chromiumAvailable()) {
        fail(out(), new Error('Chromium is not installed. Run "npx playwright install chromium".'));
      }
      const operation = store.getOperationByName(name);
      const session = store.startSession({
        targetId: operation.targetId,
        kind: 'exploration',
        actor: 'ghost',
      });
      const reader = await createBrowserFieldReader(store, { sessionId: session.id });
      try {
        const client = new GhostClient(store, reader.read);
        const result = await client.operation(name, input);
        emit(out(), { ok: result.verified, ...result }, (d) =>
          [
            `${name} → ${d.invocation.status.toUpperCase()}`,
            `  ${d.invocation.reason}`,
            `  url: ${d.invocation.url}`,
            ...Object.entries(d.output).map(([k, v]) => `  ${k}: ${v}`),
            d.invocation.missingFields.length > 0
              ? `  missing: ${d.invocation.missingFields.join(', ')}`
              : '',
          ]
            .filter(Boolean)
            .join('\n'),
        );
        if (!result.verified) process.exitCode = 1;
      } finally {
        await reader.close();
        store.closeSession(session.id);
      }
    } catch (error) {
      fail(out(), error);
    } finally {
      store.close();
    }
  });

// ---- export / import ----
program
  .command('export')
  .description('export the project as a portable, tamper-evident archive')
  .requiredOption('--out <file>', 'output path for the export bundle (.json)')
  .action((opts: { out: string }) => {
    try {
      const bundle = withStore((store) => exportProject(store));
      writeFileSync(opts.out, `${JSON.stringify(bundle)}\n`);
      emit(
        out(),
        {
          ok: true,
          out: opts.out,
          manifestHash: bundle.manifestHash,
          evidence: bundle.evidence.length,
        },
        (d) =>
          `Exported to ${d.out}\n  manifest: ${d.manifestHash}\n  evidence objects: ${d.evidence}`,
      );
    } catch (error) {
      fail(out(), error);
    }
  });

program
  .command('import')
  .description('import a project from an export bundle, verifying integrity')
  .argument('<file>', 'path to an export bundle (.json)')
  .requiredOption('--out <dir>', 'target directory for the imported project')
  .action((file: string, opts: { out: string }) => {
    try {
      const bundle = JSON.parse(readFileSync(file, 'utf-8'));
      const store = importProject(bundle, opts.out);
      const project = store.getProject();
      store.close();
      emit(
        out(),
        { ok: true, project, out: opts.out },
        (d) => `Imported project ${d.project.name} into ${d.out} (integrity verified).`,
      );
    } catch (error) {
      fail(out(), error);
    }
  });

// ---- verify ----
program
  .command('verify')
  .description('verify the integrity of all evidence in the project')
  .action(() => {
    try {
      const report = withStore((store) => {
        const results = store.listEvidence().map((e) => store.verifyEvidence(e.id));
        return {
          evidenceChecked: results.length,
          evidenceFailed: results.filter((r) => !r.ok).length,
          projectHash: store.projectContentHash(),
        };
      });
      const ok = report.evidenceFailed === 0;
      emit(
        out(),
        { ok, ...report },
        (d) =>
          `${d.ok ? 'OK' : 'FAILED'}: ${d.evidenceChecked - d.evidenceFailed}/${d.evidenceChecked} evidence intact\nproject hash: ${d.projectHash}`,
      );
      if (!ok) process.exit(1);
    } catch (error) {
      fail(out(), error);
    }
  });

// ---- doctor ----
program
  .command('doctor')
  .description('report the environment and project status')
  .action(() => {
    let sqliteOk = false;
    try {
      const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite') as {
        DatabaseSync: new (path: string) => { close(): void };
      };
      new DatabaseSync(':memory:').close();
      sqliteOk = true;
    } catch {
      sqliteOk = false;
    }
    let project: {
      name: string;
      targets: number;
      evidence: number;
      events: number;
      authorised: boolean;
    } | null = null;
    try {
      project = withStore((store) => ({
        name: store.getProject().name,
        targets: store.listTargets().length,
        evidence: store.listEvidence().length,
        events: store.listEvents().length,
        authorised: Boolean(store.getAuthorisation()),
      }));
    } catch {
      project = null;
    }
    const info = {
      ok: true,
      relicVersion: RELIC_VERSION,
      node: process.version,
      nodeSqlite: sqliteOk,
      projectDir: projectDir(),
      project,
    };
    emit(out(), info, (d) =>
      [
        `Relic ${d.relicVersion}`,
        `Node ${d.node}`,
        `node:sqlite: ${d.nodeSqlite ? 'available' : 'unavailable'}`,
        `Project dir: ${d.projectDir}`,
        d.project
          ? `Project: ${d.project.name} — ${d.project.targets} target(s), ${d.project.evidence} evidence, ${d.project.events} events, authorised: ${d.project.authorised}`
          : 'Project: none here (run "relic init")',
      ].join('\n'),
    );
  });

program
  .parseAsync(process.argv)
  .catch((error) => fail({ json: Boolean(program.opts().json) }, error));
