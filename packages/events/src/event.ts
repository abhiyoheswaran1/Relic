import { z } from 'zod';
import { createId, isId, type Clock } from '@relic/core';
import { EVENT_TYPES, EVENT_VOCABULARY_VERSION } from './vocabulary.js';

/**
 * The event envelope. Every event carries enough context to place it in a
 * causal history: a correlation id groups events from one logical operation,
 * and a causation id names the event that directly triggered this one. Payloads
 * are already redacted before they reach an event.
 */

const idString = (kind: 'project' | 'session' | 'event' | 'evidence') =>
  z.string().refine((v): boolean => isId(kind, v), { message: `Expected a ${kind} id` });

export const eventSchema = z.object({
  id: idString('event'),
  schemaVersion: z.literal(EVENT_VOCABULARY_VERSION),
  type: z.enum(EVENT_TYPES),
  timestamp: z.string().datetime({ offset: false }),
  projectId: idString('project'),
  sessionId: idString('session').optional(),
  correlationId: z.string().min(1),
  causationId: z.string().min(1).optional(),
  /** Who or what emitted the event. */
  actor: z.string().min(1).max(200),
  /** Structured, already-redacted detail. */
  payload: z.record(z.string(), z.unknown()),
  /** Evidence objects this event references. */
  evidenceRefs: z.array(idString('evidence')),
  /** Whether the payload passed through redaction before storage. */
  redactionApplied: z.boolean(),
});

export type RelicEvent = z.infer<typeof eventSchema>;

export interface NewEventInput {
  type: RelicEvent['type'];
  projectId: string;
  actor: string;
  correlationId?: string;
  causationId?: string;
  sessionId?: string;
  payload?: Record<string, unknown>;
  evidenceRefs?: string[];
  redactionApplied?: boolean;
}

/**
 * Build a validated event. When no correlation id is supplied, the event starts
 * a new correlation with its own id, so every event belongs to exactly one.
 */
export function createEvent(clock: Clock, input: NewEventInput): RelicEvent {
  const id = createId('event');
  const candidate = {
    id,
    schemaVersion: EVENT_VOCABULARY_VERSION,
    type: input.type,
    timestamp: clock.now(),
    projectId: input.projectId,
    ...(input.sessionId !== undefined ? { sessionId: input.sessionId } : {}),
    correlationId: input.correlationId ?? id,
    ...(input.causationId !== undefined ? { causationId: input.causationId } : {}),
    actor: input.actor,
    payload: input.payload ?? {},
    evidenceRefs: input.evidenceRefs ?? [],
    redactionApplied: input.redactionApplied ?? true,
  };
  return eventSchema.parse(candidate);
}
