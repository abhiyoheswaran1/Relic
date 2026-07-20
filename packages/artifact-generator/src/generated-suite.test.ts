import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { transformSync } from 'esbuild';
import { createId, fixedClock } from '@relic/core';
import { ProjectStore } from '@relic/storage';
import { REQUIRED_ACKNOWLEDGEMENT } from '@relic/policy';
import { INFERENCE_SCHEMA_VERSION } from '@relic/domain';
import { generatePlaywrightSuite } from './tests.js';

/**
 * The generated Playwright suite must be real TypeScript that a runner can load.
 * Rather than launch a browser here (covered by the live end-to-end run), this
 * test compiles the generated file and checks its structure, so a regression
 * that produces invalid output is caught in CI.
 */
let dir: string;
let store: ProjectStore;
const clock = fixedClock('2026-07-20T12:00:00.000Z', 1000);

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'relic-suite-'));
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

describe('generated Playwright suite', () => {
  it('compiles as valid TypeScript', () => {
    // A safe-to-generate claim plus a confirmed screen exercise both test kinds.
    const now = clock.now();
    store.saveInference({
      id: createId('inference'),
      schemaVersion: INFERENCE_SCHEMA_VERSION,
      projectId: store.getProject().id,
      claim: 'postal code affects delivery options',
      type: 'input-affects-outcome',
      status: 'human-confirmed',
      confidence: {
        level: 'high',
        score: 0.85,
        basis: {
          successfulReproductions: 6,
          distinctInputs: 4,
          contradictions: 0,
          humanConfirmed: true,
        },
      },
      supportingEvidence: [],
      contradictingEvidence: [],
      alternativeExplanations: [],
      experimentCount: 4,
      firstObservedAt: now,
      lastConfirmedAt: now,
      humanConfirmed: true,
      safeToGenerate: true,
      createdAt: now,
      updatedAt: now,
    });

    const artifact = generatePlaywrightSuite(store);
    const outPath = join(dir, artifact.path);
    writeFileSync(outPath, artifact.content);

    // esbuild parses TypeScript; a syntax error throws.
    expect(() =>
      transformSync(artifact.content, { loader: 'ts', sourcefile: artifact.path }),
    ).not.toThrow();

    // Structural checks: real test for the confirmed rule, import present.
    expect(artifact.content).toContain("import { test, expect } from '@playwright/test'");
    expect(artifact.content).toMatch(/test\('rule: postal code affects delivery options'/);
  });
});
