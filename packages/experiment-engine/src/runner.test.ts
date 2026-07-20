import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createId, fixedClock, isRelicError } from '@relic/core';
import { ProjectStore } from '@relic/storage';
import { REQUIRED_ACKNOWLEDGEMENT } from '@relic/policy';
import {
  HYPOTHESIS_SCHEMA_VERSION,
  EXPERIMENT_SCHEMA_VERSION,
  type Experiment,
  type Hypothesis,
} from '@relic/domain';
import { runExperiment } from './runner.js';
import { confirmInference } from './confirm.js';

let dir: string;
let store: ProjectStore;
const clock = fixedClock('2026-07-20T12:00:00.000Z', 1000);

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'relic-exp-'));
  store = ProjectStore.create(join(dir, 'p'), { name: 'Exp' }, clock);
  store.declareAuthorisation({
    targetName: 'Exp',
    owner: 'me',
    authorisedBy: 'me',
    environment: 'local',
    acknowledgement: REQUIRED_ACKNOWLEDGEMENT,
  });
});

afterEach(() => {
  store.close();
  rmSync(dir, { recursive: true, force: true });
});

function makeExperiment(overrides: Partial<Experiment> = {}): Experiment {
  const now = clock.now();
  const hypothesis: Hypothesis = store.saveHypothesis({
    id: createId('hypothesis'),
    schemaVersion: HYPOTHESIS_SCHEMA_VERSION,
    projectId: store.getProject().id,
    question: 'Does postal code change delivery options?',
    statement: 'Postal code controls delivery options',
    variable: 'postalCode',
    outcome: 'delivery options',
    status: 'open',
    createdAt: now,
    updatedAt: now,
  });
  return store.saveExperiment({
    id: createId('experiment'),
    schemaVersion: EXPERIMENT_SCHEMA_VERSION,
    projectId: store.getProject().id,
    hypothesisId: hypothesis.id,
    question: 'Does postal code change delivery options?',
    safety: 'read-only',
    variable: 'postalCode',
    variations: ['8001', '9000', '1201'],
    controlledVariables: { product: 'A' },
    budget: { reproductions: 3 },
    createdAt: now,
    updatedAt: now,
    ...overrides,
  });
}

describe('runExperiment', () => {
  it('refuses a non read-only experiment before any capture', async () => {
    const experiment = makeExperiment({ safety: 'mutating' });
    await expect(
      runExperiment(store, experiment, { probe: async () => ({ signal: 'x', evidenceRefs: [] }) }),
    ).rejects.toSatisfy((e: unknown) => isRelicError(e) && e.code === 'POLICY_DENIED');
  });

  it('detects an effect when the signal differs across variations, and supports the hypothesis', async () => {
    const experiment = makeExperiment();
    // Signal depends on the variation -> the variable has an effect.
    const result = await runExperiment(store, experiment, {
      clock,
      probe: async (variation) => ({ signal: `options-for-${variation}`, evidenceRefs: [] }),
    });

    expect(result.run.differsAcrossVariations).toBe(true);
    expect(result.run.contradictions).toBe(0);
    expect(store.getHypothesis(experiment.hypothesisId).status).toBe('supported');

    const inference = store.getInference(result.inferenceId);
    expect(inference.claim).toContain('affects');
    expect(inference.status).toBe('inferred');
    expect(inference.confidence.basis.distinctInputs).toBe(3);
  });

  it('reports no effect when the signal is constant, and refutes the hypothesis', async () => {
    const experiment = makeExperiment();
    const result = await runExperiment(store, experiment, {
      clock,
      probe: async () => ({ signal: 'same-options', evidenceRefs: [] }),
    });

    expect(result.run.differsAcrossVariations).toBe(false);
    expect(store.getHypothesis(experiment.hypothesisId).status).toBe('refuted');
    expect(store.getInference(result.inferenceId).claim).toContain('does not affect');
  });

  it('flags contradiction when repeats of one variation disagree', async () => {
    const experiment = makeExperiment();
    let flip = 0;
    const result = await runExperiment(store, experiment, {
      clock,
      probe: async (variation) => {
        // The first variation is noisy: its repeats disagree.
        if (variation === '8001') {
          flip += 1;
          return { signal: `noise-${flip}`, evidenceRefs: [] };
        }
        return { signal: 'stable', evidenceRefs: [] };
      },
    });
    expect(result.run.contradictions).toBeGreaterThan(0);
    expect(store.getHypothesis(experiment.hypothesisId).status).toBe('inconclusive');
    expect(store.getInference(result.inferenceId).status).toBe('contradicted');
  });

  it('strengthens confidence across repeated runs and updates in place', async () => {
    const experiment = makeExperiment();
    const probe = { probe: async (v: string) => ({ signal: `x-${v}`, evidenceRefs: [] }), clock };

    const first = await runExperiment(store, experiment, probe);
    const second = await runExperiment(store, experiment, probe);

    // Same inference updated, not duplicated.
    expect(second.inferenceId).toBe(first.inferenceId);
    expect(store.listInferences()).toHaveLength(1);
    const inf = store.getInference(second.inferenceId);
    expect(inf.experimentCount).toBe(2);
  });
});

describe('confirmInference', () => {
  it('lifts a confirmed inference to high and marks it safe to generate', async () => {
    const experiment = makeExperiment();
    const result = await runExperiment(store, experiment, {
      clock,
      probe: async (v) => ({ signal: `x-${v}`, evidenceRefs: [] }),
    });
    const confirmed = confirmInference(store, result.inferenceId, true, clock);
    expect(confirmed.status).toBe('human-confirmed');
    expect(confirmed.confidence.level).toBe('high');
    expect(confirmed.safeToGenerate).toBe(true);
  });

  it('rejecting marks it contradicted and not safe to generate', async () => {
    const experiment = makeExperiment();
    const result = await runExperiment(store, experiment, {
      clock,
      probe: async (v) => ({ signal: `x-${v}`, evidenceRefs: [] }),
    });
    const rejected = confirmInference(store, result.inferenceId, false, clock);
    expect(rejected.status).toBe('contradicted');
    expect(rejected.safeToGenerate).toBe(false);
  });
});
