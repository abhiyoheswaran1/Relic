import { z } from 'zod';
import { auditFields, idSchema } from './common.js';

/**
 * ArchaeologyProject — the top-level container. One project holds one
 * investigation: its target, authorisation, policy, sessions, evidence, and
 * events. A project maps to one portable directory on disk.
 */
export const PROJECT_SCHEMA_VERSION = 1;

export const archaeologyProjectSchema = z.object({
  id: idSchema('project'),
  schemaVersion: z.literal(PROJECT_SCHEMA_VERSION),
  name: z.string().min(1).max(200),
  description: z.string().max(2000).optional(),
  /** The Relic version that created the project, for forward-compatibility checks. */
  relicVersion: z.string().min(1),
  ...auditFields,
});

export type ArchaeologyProject = z.infer<typeof archaeologyProjectSchema>;
