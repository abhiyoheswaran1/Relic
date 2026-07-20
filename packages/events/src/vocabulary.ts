/**
 * The normalised event vocabulary. Adapter-specific data is converted into
 * these shared terms so the rest of Relic reasons in one language. This list
 * covers only what Phase 1 emits; later phases extend it, and the schema
 * version guards against a project holding events this build cannot read.
 */
export const EVENT_VOCABULARY_VERSION = 1;

export const EVENT_TYPES = [
  'project.created',
  'target.added',
  'authorisation.declared',
  'policy.configured',
  'session.started',
  'session.closed',
  'observation.recorded',
  'evidence.attached',
  'hypothesis.created',
  'experiment.created',
  'experiment.completed',
  'inference.updated',
  'inference.confirmed',
  'operation.defined',
  'operation.invoked',
  'exploration.started',
  'exploration.completed',
  'action.queued',
  'export.produced',
  'import.completed',
] as const;

export type EventType = (typeof EVENT_TYPES)[number];

const EVENT_TYPE_SET = new Set<string>(EVENT_TYPES);

export function isEventType(value: unknown): value is EventType {
  return typeof value === 'string' && EVENT_TYPE_SET.has(value);
}
