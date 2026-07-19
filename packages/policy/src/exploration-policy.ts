import { z } from 'zod';
import { isId } from '@relic/core';

/**
 * ExplorationPolicy — the boundaries within which Relic may act on a target.
 * The schema is versioned, and the defaults are conservative: mutations and
 * destructive actions are off, rate limits are low, and sensitive actions
 * require confirmation. Nothing in this build explores, but the policy and its
 * evaluator exist now so the capability cannot ship without limits.
 */
export const POLICY_SCHEMA_VERSION = 1;

const id = (kind: 'policy' | 'project') =>
  z.string().refine((v): boolean => isId(kind, v), { message: `Expected a ${kind} id` });

export const explorationMode = z.enum(['conservative', 'standard', 'aggressive']);
export type ExplorationMode = z.infer<typeof explorationMode>;

export const explorationLimitsSchema = z.object({
  maxDepth: z.number().int().positive().max(1000),
  maxActions: z.number().int().positive().max(1_000_000),
  maxRequestsPerMinute: z.number().int().positive().max(10_000),
});

export const explorationPermissionsSchema = z.object({
  allowMutations: z.boolean(),
  allowFileDownloads: z.boolean(),
  allowExternalNavigation: z.boolean(),
  allowDestructiveActions: z.boolean(),
});

export const policyRedactionSchema = z.object({
  secrets: z.enum(['strict', 'off']),
  personalData: z.enum(['mask', 'off']),
  screenshots: z.enum(['review', 'store', 'skip']),
});

export const policyRetentionSchema = z.object({
  rawEvidenceDays: z.number().int().positive().max(36_500),
  derivedArtifactDays: z.number().int().positive().max(36_500),
});

/** Sensitive action categories that require explicit confirmation by default. */
export const DEFAULT_CONFIRMATION_CATEGORIES = [
  'delete',
  'submit_payment',
  'send_message',
  'invite_user',
  'change_permissions',
] as const;

export const explorationPolicySchema = z.object({
  id: id('policy'),
  schemaVersion: z.literal(POLICY_SCHEMA_VERSION),
  projectId: id('project'),
  mode: explorationMode,
  limits: explorationLimitsSchema,
  permissions: explorationPermissionsSchema,
  requireConfirmationFor: z.array(z.string().min(1)),
  redaction: policyRedactionSchema,
  retention: policyRetentionSchema,
  createdAt: z.string().datetime({ offset: false }),
  updatedAt: z.string().datetime({ offset: false }),
});

export type ExplorationPolicy = z.infer<typeof explorationPolicySchema>;

/** The conservative defaults every new project starts from. */
export function defaultExplorationPolicy(params: {
  id: string;
  projectId: string;
  timestamp: string;
}): ExplorationPolicy {
  return {
    id: params.id,
    schemaVersion: POLICY_SCHEMA_VERSION,
    projectId: params.projectId,
    mode: 'conservative',
    limits: { maxDepth: 8, maxActions: 500, maxRequestsPerMinute: 30 },
    permissions: {
      allowMutations: false,
      allowFileDownloads: true,
      allowExternalNavigation: false,
      allowDestructiveActions: false,
    },
    requireConfirmationFor: [...DEFAULT_CONFIRMATION_CATEGORIES],
    redaction: { secrets: 'strict', personalData: 'mask', screenshots: 'review' },
    retention: { rawEvidenceDays: 30, derivedArtifactDays: 365 },
    createdAt: params.timestamp,
    updatedAt: params.timestamp,
  };
}
