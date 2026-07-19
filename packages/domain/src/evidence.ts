import { z } from 'zod';
import { idSchema, isoTimestamp, sha256Hex } from './common.js';

/**
 * EvidenceObject — the durable record of one piece of captured evidence. The
 * bytes themselves live in the content-addressed evidence store, keyed by
 * `contentHash`; this aggregate holds the metadata and the redaction record.
 *
 * Evidence is the ground truth every later inference must trace back to, so an
 * evidence object is written once and never edited.
 */
export const EVIDENCE_SCHEMA_VERSION = 1;

export const evidenceKind = z.enum([
  'dom-snapshot',
  'accessibility-tree',
  'screenshot',
  'network-request',
  'network-response',
  'console-log',
  'http-exchange',
  'imported-document',
  'note',
]);
export type EvidenceKind = z.infer<typeof evidenceKind>;

export const redactionFindingSchema = z.object({
  ruleId: z.string(),
  category: z.enum(['secret', 'personal-data']),
  count: z.number().int().nonnegative(),
});
export type RedactionFindingRecord = z.infer<typeof redactionFindingSchema>;

export const evidenceObjectSchema = z.object({
  id: idSchema('evidence'),
  schemaVersion: z.literal(EVIDENCE_SCHEMA_VERSION),
  projectId: idSchema('project'),
  sessionId: idSchema('session').optional(),
  kind: evidenceKind,
  /** IANA media type of the stored (redacted) bytes. */
  mediaType: z.string().min(1).max(200),
  /** SHA-256 of the redacted bytes as stored — the content-addressed key. */
  contentHash: sha256Hex,
  byteLength: z.number().int().nonnegative(),
  /** What the redaction pass removed. Empty when nothing matched. */
  redaction: z.array(redactionFindingSchema),
  /** Whether redaction ran at all (false only for content types redaction cannot process). */
  redactionApplied: z.boolean(),
  /** Free-form source label, e.g. a URL or a demonstration step. Redacted upstream. */
  source: z.string().max(2000).optional(),
  capturedAt: isoTimestamp,
});

export type EvidenceObject = z.infer<typeof evidenceObjectSchema>;
