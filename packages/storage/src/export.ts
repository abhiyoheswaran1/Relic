import { z } from 'zod';
import { hashCanonical } from '@relic/core';
import {
  archaeologyProjectSchema,
  targetSchema,
  sessionSchema,
  observationSchema,
  evidenceObjectSchema,
  hypothesisSchema,
  experimentSchema,
  experimentRunSchema,
  inferenceSchema,
  semanticOperationSchema,
  operationInvocationSchema,
  explorationRunSchema,
  apiEndpointSchema,
} from '@relic/domain';
import { authorisationDeclarationSchema, explorationPolicySchema } from '@relic/policy';
import { eventSchema } from '@relic/events';
import type { ProjectStore } from './project-store.js';

/**
 * Export produces a single deterministic, tamper-evident archive. Records are
 * ordered by id and blobs by content hash, canonical JSON fixes the byte layout,
 * and a manifest hash covers the whole body — so the same project always exports
 * to the same bytes, and any change to the bytes breaks the manifest hash.
 */
export const EXPORT_FORMAT = 'relic-export';
export const EXPORT_FORMAT_VERSION = 5;

const blobSchema = z.object({
  contentHash: z.string().regex(/^[0-9a-f]{64}$/),
  base64: z.string(),
});

export const exportBundleBodySchema = z.object({
  format: z.literal(EXPORT_FORMAT),
  formatVersion: z.literal(EXPORT_FORMAT_VERSION),
  project: archaeologyProjectSchema,
  authorisation: authorisationDeclarationSchema.nullable(),
  policy: explorationPolicySchema,
  targets: z.array(targetSchema),
  sessions: z.array(sessionSchema),
  observations: z.array(observationSchema),
  evidence: z.array(evidenceObjectSchema),
  hypotheses: z.array(hypothesisSchema),
  experiments: z.array(experimentSchema),
  experimentRuns: z.array(experimentRunSchema),
  inferences: z.array(inferenceSchema),
  operations: z.array(semanticOperationSchema),
  invocations: z.array(operationInvocationSchema),
  explorationRuns: z.array(explorationRunSchema),
  apiEndpoints: z.array(apiEndpointSchema),
  events: z.array(eventSchema),
  blobs: z.array(blobSchema),
});

export const exportBundleSchema = exportBundleBodySchema.extend({
  manifestHash: z.string().regex(/^[0-9a-f]{64}$/),
});

export type ExportBundle = z.infer<typeof exportBundleSchema>;
export type ExportBundleBody = z.infer<typeof exportBundleBodySchema>;

export function exportProject(store: ProjectStore): ExportBundle {
  const evidence = store.listEvidence();

  // One blob per distinct content hash, sorted for determinism.
  const hashes = [...new Set(evidence.map((e) => e.contentHash))].sort();
  const blobs = hashes.map((contentHash) => ({
    contentHash,
    base64: Buffer.from(store.evidenceStore.read(contentHash)).toString('base64'),
  }));

  const body: ExportBundleBody = {
    format: EXPORT_FORMAT,
    formatVersion: EXPORT_FORMAT_VERSION,
    project: store.getProject(),
    authorisation: store.getAuthorisation() ?? null,
    policy: store.getPolicy(),
    targets: store.listTargets(),
    sessions: store.listSessions(),
    observations: store.listObservations(),
    evidence,
    hypotheses: store.listHypotheses(),
    experiments: store.listExperiments(),
    experimentRuns: store.listExperimentRuns(),
    inferences: store.listInferences(),
    operations: store.listOperations(),
    invocations: store.listInvocations(),
    explorationRuns: store.listExplorationRuns(),
    apiEndpoints: store.listApiEndpoints(),
    events: store.listEvents(),
    blobs,
  };

  return { ...body, manifestHash: hashCanonical(body) };
}

/** Recompute the manifest hash of a bundle body. */
export function computeManifestHash(body: ExportBundleBody): string {
  return hashCanonical(body);
}
