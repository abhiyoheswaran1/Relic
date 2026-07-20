import { z } from 'zod';
import { auditFields, idSchema, isoTimestamp } from './common.js';

/**
 * Confidence and inference. Relic never reduces a conclusion to one opaque
 * score: an inference carries its status, the evidence for and against it, the
 * alternatives considered, and a confidence assessment whose basis is spelled
 * out. The score is a documented heuristic, not a calibrated probability, and
 * the basis is shown alongside it so a reader can judge it independently.
 */
export const INFERENCE_SCHEMA_VERSION = 1;

export const confidenceLevel = z.enum(['low', 'medium', 'high']);
export type ConfidenceLevel = z.infer<typeof confidenceLevel>;

export const confidenceBasisSchema = z.object({
  successfulReproductions: z.number().int().nonnegative(),
  distinctInputs: z.number().int().nonnegative(),
  contradictions: z.number().int().nonnegative(),
  humanConfirmed: z.boolean(),
});
export type ConfidenceBasis = z.infer<typeof confidenceBasisSchema>;

export const confidenceAssessmentSchema = z.object({
  level: confidenceLevel,
  /** A heuristic score in [0,1]. Not a calibrated probability; read with the basis. */
  score: z.number().min(0).max(1),
  basis: confidenceBasisSchema,
});
export type ConfidenceAssessment = z.infer<typeof confidenceAssessmentSchema>;

export const inferenceStatus = z.enum([
  'observed',
  'inferred',
  'hypothesised',
  'contradicted',
  'human-confirmed',
  'stale',
  'unresolved',
]);
export type InferenceStatus = z.infer<typeof inferenceStatus>;

export const inferenceSchema = z.object({
  id: idSchema('inference'),
  schemaVersion: z.literal(INFERENCE_SCHEMA_VERSION),
  projectId: idSchema('project'),
  /** The hypothesis this inference answers, when it came from an experiment. */
  hypothesisId: idSchema('hypothesis').optional(),
  claim: z.string().min(1).max(2000),
  /** What kind of claim this is, e.g. `input-controls-output`, `field-required`. */
  type: z.string().min(1).max(120),
  status: inferenceStatus,
  confidence: confidenceAssessmentSchema,
  supportingEvidence: z.array(z.string()),
  contradictingEvidence: z.array(z.string()),
  alternativeExplanations: z.array(z.string()),
  experimentCount: z.number().int().nonnegative(),
  firstObservedAt: isoTimestamp,
  lastConfirmedAt: isoTimestamp,
  humanConfirmed: z.boolean(),
  /** Whether this inference is trustworthy enough to generate tests or code from. */
  safeToGenerate: z.boolean(),
  ...auditFields,
});
export type Inference = z.infer<typeof inferenceSchema>;
