import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createId, fixedClock } from '@relic/core';
import { ProjectStore } from '@relic/storage';
import { REQUIRED_ACKNOWLEDGEMENT } from '@relic/policy';
import { INFERENCE_SCHEMA_VERSION, type Inference } from '@relic/domain';
import {
  generateFunctionalSpec,
  generatePlaywrightSuite,
  generateEvidenceReport,
} from './index.js';

let dir: string;
let store: ProjectStore;
const clock = fixedClock('2026-07-20T12:00:00.000Z', 1000);

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'relic-gen-'));
  store = ProjectStore.create(join(dir, 'p'), { name: 'CRM' }, clock);
  store.declareAuthorisation({
    targetName: 'CRM',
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

function addInference(
  claim: string,
  safe: boolean,
  humanConfirmed: boolean,
  evidenceRefs: string[] = [],
): Inference {
  const now = clock.now();
  return store.saveInference({
    id: createId('inference'),
    schemaVersion: INFERENCE_SCHEMA_VERSION,
    projectId: store.getProject().id,
    claim,
    type: 'input-affects-outcome',
    status: humanConfirmed ? 'human-confirmed' : safe ? 'inferred' : 'hypothesised',
    confidence: {
      level: safe ? 'high' : 'low',
      score: safe ? 0.85 : 0.3,
      basis: {
        successfulReproductions: safe ? 6 : 1,
        distinctInputs: safe ? 4 : 1,
        contradictions: 0,
        humanConfirmed,
      },
    },
    supportingEvidence: evidenceRefs,
    contradictingEvidence: [],
    alternativeExplanations: ['Some other variable could co-vary.'],
    experimentCount: safe ? 4 : 1,
    firstObservedAt: now,
    lastConfirmedAt: now,
    humanConfirmed,
    safeToGenerate: safe,
    createdAt: now,
    updatedAt: now,
  });
}

describe('generateFunctionalSpec', () => {
  it('separates established from tentative claims and never asserts an unconfirmed one as fact', () => {
    addInference('postal code affects delivery options', true, true);
    addInference('the referrer affects pricing', false, false);

    const artifact = generateFunctionalSpec(store);
    expect(artifact.content).toContain('Established rules');
    expect(artifact.content).toContain('postal code affects delivery options');
    expect(artifact.content).toContain('Confirmed (human-verified)');
    // The unconfirmed claim appears only under the tentative heading, labelled Unconfirmed.
    expect(artifact.content).toContain('Tentative and unresolved');
    expect(artifact.content).toContain('the referrer affects pricing — Unconfirmed');
  });

  it('does not claim full coverage; reports what was discovered', () => {
    const artifact = generateFunctionalSpec(store);
    expect(artifact.content).toContain('measured against the behaviour discovered');
  });
});

describe('generatePlaywrightSuite', () => {
  it('asserts safe claims and skips unconfirmed ones', () => {
    addInference('postal code affects delivery options', true, true);
    addInference('the referrer affects pricing', false, false);

    const artifact = generatePlaywrightSuite(store);
    // Safe claim becomes a real test.
    expect(artifact.content).toMatch(/test\('rule: postal code affects delivery options'/);
    // Unconfirmed claim becomes a skipped placeholder, not a passing assertion.
    expect(artifact.content).toMatch(
      /test\.skip\('rule \(unconfirmed\): the referrer affects pricing'/,
    );
    expect(artifact.content).toContain("import { test, expect } from '@playwright/test'");
  });

  it('produces a syntactically plausible spec with a base URL from the target', () => {
    store.addTarget({
      name: 'CRM',
      kind: 'web-app',
      environment: 'local',
      baseUrl: 'http://crm.test',
    });
    const artifact = generatePlaywrightSuite(store);
    expect(artifact.content).toContain("process.env.RELIC_BASE_URL ?? 'http://crm.test'");
    expect(artifact.path).toBe('relic-regression.spec.ts');
  });
});

describe('generateEvidenceReport', () => {
  it('links claims to evidence and reports integrity', () => {
    const ev = store.recordEvidence({
      kind: 'note',
      mediaType: 'text/plain',
      content: 'observed',
    }).evidence;
    addInference('postal code affects delivery options', true, true, [ev.id]);

    const artifact = generateEvidenceReport(store);
    expect(artifact.content).toContain(ev.id);
    expect(artifact.content).toContain('intact');
    expect(artifact.content).toContain('## Claims and their evidence');
  });
});
