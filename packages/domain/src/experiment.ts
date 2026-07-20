import { z } from 'zod';
import { auditFields, idSchema, isoTimestamp } from './common.js';

/**
 * Hypotheses and experiments. A hypothesis is a question about behaviour and a
 * proposed answer. An experiment tests it by observing the system under
 * controlled variation. In this build experiments are read-only: they navigate
 * and observe, they never submit, mutate, or act, so a conservative policy
 * permits them. Destructive or mutating experiments are modelled but refused.
 */
export const HYPOTHESIS_SCHEMA_VERSION = 1;
export const EXPERIMENT_SCHEMA_VERSION = 1;
export const EXPERIMENT_RUN_SCHEMA_VERSION = 1;

export const hypothesisStatus = z.enum(['open', 'supported', 'refuted', 'inconclusive']);
export type HypothesisStatus = z.infer<typeof hypothesisStatus>;

export const hypothesisSchema = z.object({
  id: idSchema('hypothesis'),
  schemaVersion: z.literal(HYPOTHESIS_SCHEMA_VERSION),
  projectId: idSchema('project'),
  question: z.string().min(1).max(2000),
  statement: z.string().min(1).max(2000),
  /** The variable the experiment changes. */
  variable: z.string().min(1).max(200),
  /** The outcome the variable is thought to affect. */
  outcome: z.string().min(1).max(200),
  status: hypothesisStatus,
  ...auditFields,
});
export type Hypothesis = z.infer<typeof hypothesisSchema>;

export const safetyClassification = z.enum(['read-only', 'mutating', 'destructive']);
export type SafetyClassification = z.infer<typeof safetyClassification>;

export const experimentSchema = z.object({
  id: idSchema('experiment'),
  schemaVersion: z.literal(EXPERIMENT_SCHEMA_VERSION),
  projectId: idSchema('project'),
  hypothesisId: idSchema('hypothesis'),
  question: z.string().min(1).max(2000),
  safety: safetyClassification,
  /** The variable being changed and the values it takes across probes. */
  variable: z.string().min(1).max(200),
  variations: z.array(z.string().min(1)).min(2),
  /** Variables held constant, for the record. */
  controlledVariables: z.record(z.string(), z.string()),
  budget: z.object({
    reproductions: z.number().int().positive().max(50),
  }),
  ...auditFields,
});
export type Experiment = z.infer<typeof experimentSchema>;

export const variationOutcomeSchema = z.object({
  variation: z.string(),
  /** A stable hash of the observed signal for this variation. */
  signalHash: z.string(),
  /** Whether repeated probes of this variation agreed. */
  consistent: z.boolean(),
  evidenceRefs: z.array(z.string()),
});
export type VariationOutcome = z.infer<typeof variationOutcomeSchema>;

export const experimentRunSchema = z.object({
  id: idSchema('experimentRun'),
  schemaVersion: z.literal(EXPERIMENT_RUN_SCHEMA_VERSION),
  projectId: idSchema('project'),
  experimentId: idSchema('experiment'),
  ranAt: isoTimestamp,
  reproductions: z.number().int().positive(),
  outcomes: z.array(variationOutcomeSchema),
  /** True when the outcome differed across variations — the variable had an effect. */
  differsAcrossVariations: z.boolean(),
  /** How many variations produced inconsistent repeats (noise or contradiction). */
  contradictions: z.number().int().nonnegative(),
  interpretation: z.string().min(1).max(2000),
});
export type ExperimentRun = z.infer<typeof experimentRunSchema>;
