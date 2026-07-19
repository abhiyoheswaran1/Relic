import { z } from 'zod';
import { parse, stringify } from 'yaml';
import { RelicError } from '@relic/core';
import {
  explorationLimitsSchema,
  explorationMode,
  explorationPermissionsSchema,
  policyRedactionSchema,
  policyRetentionSchema,
  type ExplorationPolicy,
} from './exploration-policy.js';

/**
 * The editable view of a policy. Identity and timestamps are managed by Relic
 * and are not part of the YAML a user edits, so a bad edit cannot forge an id
 * or backdate a change.
 */
export const explorationPolicyDocumentSchema = z.object({
  mode: explorationMode,
  limits: explorationLimitsSchema,
  permissions: explorationPermissionsSchema,
  requireConfirmationFor: z.array(z.string().min(1)),
  redaction: policyRedactionSchema,
  retention: policyRetentionSchema,
});

export type ExplorationPolicyDocument = z.infer<typeof explorationPolicyDocumentSchema>;

/** Render a policy as the editable YAML document. */
export function policyToYaml(policy: ExplorationPolicy): string {
  const doc: ExplorationPolicyDocument = {
    mode: policy.mode,
    limits: policy.limits,
    permissions: policy.permissions,
    requireConfirmationFor: policy.requireConfirmationFor,
    redaction: policy.redaction,
    retention: policy.retention,
  };
  return stringify(doc, { sortMapEntries: true });
}

/**
 * Apply an edited YAML document to an existing policy, producing a new policy.
 * Identity and creation time are preserved; the update time advances. A
 * malformed or invalid document is rejected with a validation error.
 */
export function applyPolicyYaml(
  existing: ExplorationPolicy,
  yamlText: string,
  timestamp: string,
): ExplorationPolicy {
  let raw: unknown;
  try {
    raw = parse(yamlText);
  } catch (error) {
    throw new RelicError(
      'VALIDATION_FAILED',
      'Policy YAML could not be parsed',
      {},
      { cause: error },
    );
  }

  const parsed = explorationPolicyDocumentSchema.safeParse(raw);
  if (!parsed.success) {
    throw new RelicError('VALIDATION_FAILED', 'Policy document is invalid', {
      issues: parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
    });
  }

  return {
    ...existing,
    ...parsed.data,
    updatedAt: timestamp,
  };
}
