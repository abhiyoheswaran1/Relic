import { z } from 'zod';
import { idSchema, isoTimestamp } from './common.js';

/**
 * Observation — a single captured datum within a session, linked to the
 * evidence that backs it. Imports create observations from a bundle; manual
 * capture (Phase 2) and exploration (Phase 7) will create them too. Keeping the
 * link explicit means every observation can be traced to immutable evidence.
 */
export const OBSERVATION_SCHEMA_VERSION = 1;

export const observationSchema = z.object({
  id: idSchema('observation'),
  schemaVersion: z.literal(OBSERVATION_SCHEMA_VERSION),
  projectId: idSchema('project'),
  sessionId: idSchema('session'),
  /** Short vocabulary term describing what was observed, e.g. `page.loaded`. */
  kind: z.string().min(1).max(120),
  /** Human-readable summary. Redacted upstream. */
  summary: z.string().max(2000),
  /** Evidence objects that support this observation. */
  evidenceRefs: z.array(idSchema('evidence')),
  observedAt: isoTimestamp,
});

export type Observation = z.infer<typeof observationSchema>;
