export * from './spec.js';
export * from './tests.js';
export * from './evidence-report.js';

import type { ProjectStore } from '@relic/storage';
import { generateFunctionalSpec, type GeneratedArtifact } from './spec.js';
import { generatePlaywrightSuite } from './tests.js';
import { generateEvidenceReport } from './evidence-report.js';

/** Generate every artifact Relic can produce from the current project state. */
export function generateAll(store: ProjectStore): GeneratedArtifact[] {
  return [
    generateFunctionalSpec(store),
    generateEvidenceReport(store),
    generatePlaywrightSuite(store),
  ];
}
