import { z } from 'zod';
import { auditFields, idSchema, isoTimestamp } from './common.js';

/**
 * SemanticOperation — the Ghost API primitive. A semantic operation exposes a
 * named, stable capability over a system that may have no formal API, such as
 * `delivery.options` or `invoice.lookup`. It records how the operation is
 * implemented, how its outcome is verified, and the evidence and confidence
 * behind it.
 *
 * In this build operations are read-only: they navigate to a URL built from
 * their inputs and extract named output fields. Completing the navigation is not
 * enough — the operation verifies that the expected fields were actually
 * observed, so a call that returns success means the result was seen, not merely
 * that a page loaded.
 */
export const OPERATION_SCHEMA_VERSION = 1;
export const INVOCATION_SCHEMA_VERSION = 1;

export const operationKind = z.enum(['read']);
export type OperationKind = z.infer<typeof operationKind>;

export const operationParamSchema = z.object({
  name: z.string().min(1).max(120),
  in: z.enum(['query', 'path']),
  required: z.boolean(),
  description: z.string().max(500).optional(),
});
export type OperationParam = z.infer<typeof operationParamSchema>;

export const operationOutputFieldSchema = z.object({
  name: z.string().min(1).max(120),
  /** CSS selector whose text is the field value. */
  selector: z.string().min(1).max(500),
  required: z.boolean(),
});
export type OperationOutputField = z.infer<typeof operationOutputFieldSchema>;

export const semanticOperationSchema = z.object({
  id: idSchema('operation'),
  schemaVersion: z.literal(OPERATION_SCHEMA_VERSION),
  projectId: idSchema('project'),
  targetId: idSchema('target'),
  /** Stable semantic name, e.g. `delivery.options`. */
  name: z
    .string()
    .min(1)
    .max(120)
    .regex(/^[a-z][a-z0-9]*(\.[a-z][a-z0-9]*)*$/, 'Use dotted lowercase, e.g. delivery.options'),
  description: z.string().max(2000),
  kind: operationKind,
  /** URL path relative to the target base URL, with `{param}` placeholders. */
  urlTemplate: z.string().min(1).max(2000),
  input: z.array(operationParamSchema),
  output: z.array(operationOutputFieldSchema),
  preconditions: z.array(z.string()),
  /** Read operations have no side effects. */
  sideEffects: z.literal('none'),
  idempotent: z.literal(true),
  /** Verification: require every declared output field to be present and non-empty. */
  verification: z.object({ requireAllFields: z.boolean() }),
  knownFailureStates: z.array(z.string()),
  /** How many times this operation has been verified successfully. */
  verifiedInvocations: z.number().int().nonnegative(),
  /** Optional link to an inference that supports this operation's behaviour. */
  inferenceId: idSchema('inference').optional(),
  ...auditFields,
});
export type SemanticOperation = z.infer<typeof semanticOperationSchema>;

export const invocationStatus = z.enum(['verified', 'unverified', 'failed']);
export type InvocationStatus = z.infer<typeof invocationStatus>;

export const operationInvocationSchema = z.object({
  id: idSchema('invocation'),
  schemaVersion: z.literal(INVOCATION_SCHEMA_VERSION),
  projectId: idSchema('project'),
  operationId: idSchema('operation'),
  input: z.record(z.string(), z.string()),
  url: z.string(),
  output: z.record(z.string(), z.string()),
  status: invocationStatus,
  /** Which required fields were missing, when status is not verified. */
  missingFields: z.array(z.string()),
  reason: z.string().max(2000),
  evidenceRefs: z.array(idSchema('evidence')),
  ranAt: isoTimestamp,
});
export type OperationInvocation = z.infer<typeof operationInvocationSchema>;
