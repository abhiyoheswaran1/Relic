import { z } from 'zod';
import { auditFields, idSchema, isoTimestamp } from './common.js';

/**
 * Session — one bounded stretch of interaction with a target: a manual
 * demonstration, an import, or (later) an exploration run. Observations, events,
 * and evidence are grouped under the session that produced them.
 */
export const SESSION_SCHEMA_VERSION = 1;

export const sessionKind = z.enum(['manual-demonstration', 'import', 'exploration']);
export type SessionKind = z.infer<typeof sessionKind>;

export const sessionStatus = z.enum(['open', 'closed']);
export type SessionStatus = z.infer<typeof sessionStatus>;

export const sessionSchema = z.object({
  id: idSchema('session'),
  schemaVersion: z.literal(SESSION_SCHEMA_VERSION),
  projectId: idSchema('project'),
  targetId: idSchema('target'),
  kind: sessionKind,
  status: sessionStatus,
  /** Who or what acted during the session (a person's label, or a Relic component). */
  actor: z.string().min(1).max(200),
  startedAt: isoTimestamp,
  closedAt: isoTimestamp.optional(),
  note: z.string().max(2000).optional(),
  ...auditFields,
});

export type Session = z.infer<typeof sessionSchema>;
