import { z } from 'zod';
import { idSchema, isoTimestamp } from './common.js';

/**
 * Autonomous bounded exploration. An exploration run navigates a target within
 * the policy's limits, capturing screens it has not seen and recording what it
 * found. It never acts on anything sensitive: a link that looks like it triggers
 * a confirmation-required action is placed in an approval queue for a human,
 * not followed. The run records its budget, what it covered, why it stopped, and
 * everything it deferred, so the exploration is fully accountable.
 */
export const EXPLORATION_RUN_SCHEMA_VERSION = 1;

export const queuedActionSchema = z.object({
  id: idSchema('queuedAction'),
  /** The URL the action would navigate to. */
  url: z.string(),
  /** A human-readable label for the action (link text, when available). */
  label: z.string().max(500),
  /** Why this was deferred, e.g. the confirmation category it matched. */
  reason: z.string().max(500),
  category: z.string().max(120),
  /** Where it was found. */
  foundOnUrl: z.string(),
  status: z.enum(['pending', 'approved', 'rejected']),
});
export type QueuedAction = z.infer<typeof queuedActionSchema>;

export const explorationStopReason = z.enum([
  'frontier-exhausted',
  'action-budget-reached',
  'no-new-screens',
  'rate-limit-reached',
]);
export type ExplorationStopReason = z.infer<typeof explorationStopReason>;

export const explorationRunSchema = z.object({
  id: idSchema('explorationRun'),
  schemaVersion: z.literal(EXPLORATION_RUN_SCHEMA_VERSION),
  projectId: idSchema('project'),
  targetId: idSchema('target'),
  sessionId: idSchema('session'),
  seedUrls: z.array(z.string()).min(1),
  startedAt: isoTimestamp,
  finishedAt: isoTimestamp,
  stopReason: explorationStopReason,
  stats: z.object({
    pagesVisited: z.number().int().nonnegative(),
    newScreens: z.number().int().nonnegative(),
    linksSeen: z.number().int().nonnegative(),
    externalSkipped: z.number().int().nonnegative(),
    actionsQueued: z.number().int().nonnegative(),
  }),
  /** The routes visited, in order. */
  visitedRoutes: z.array(z.string()),
  /** Actions deferred to a human. */
  queuedActions: z.array(queuedActionSchema),
});
export type ExplorationRun = z.infer<typeof explorationRunSchema>;
