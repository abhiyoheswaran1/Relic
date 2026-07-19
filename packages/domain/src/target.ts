import { z } from 'zod';
import { auditFields, idSchema, isoTimestamp } from './common.js';

/**
 * Target — the authorised system under investigation. Phase 1 supports three
 * kinds; only their identity and boundaries are modelled here. Adapters that
 * actually observe them arrive in later phases.
 */
export const TARGET_SCHEMA_VERSION = 1;

export const targetKind = z.enum(['web-app', 'http-api', 'imported-bundle']);
export type TargetKind = z.infer<typeof targetKind>;

export const targetEnvironment = z.enum(['local', 'staging', 'production', 'other']);
export type TargetEnvironment = z.infer<typeof targetEnvironment>;

export const targetSchema = z.object({
  id: idSchema('target'),
  schemaVersion: z.literal(TARGET_SCHEMA_VERSION),
  projectId: idSchema('project'),
  name: z.string().min(1).max(200),
  kind: targetKind,
  /** Base URL for web-app and http-api targets; absent for imported bundles. */
  baseUrl: z.string().url().optional(),
  environment: targetEnvironment,
  description: z.string().max(2000).optional(),
  ...auditFields,
});

export type Target = z.infer<typeof targetSchema>;

/**
 * TargetFingerprint — a hash of stable, observed attributes of a target at a
 * point in time. It lets later phases decide whether an inference still applies
 * to the current version of the system, or has gone stale.
 */
export const FINGERPRINT_SCHEMA_VERSION = 1;

export const targetFingerprintSchema = z.object({
  id: idSchema('fingerprint'),
  schemaVersion: z.literal(FINGERPRINT_SCHEMA_VERSION),
  targetId: idSchema('target'),
  capturedAt: isoTimestamp,
  /** Observed attributes (e.g. title, framework markers). Values are redacted upstream. */
  attributes: z.record(z.string(), z.string()),
  /** Hash over the canonical attributes; two equal fingerprints mean the same observed surface. */
  fingerprintHash: z.string().regex(/^[0-9a-f]{64}$/),
});

export type TargetFingerprint = z.infer<typeof targetFingerprintSchema>;
