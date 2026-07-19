import { describe, it, expect } from 'vitest';
import { fixedClock, createId, canonicalJson } from '@relic/core';
import { createEvent, eventSchema, isEventType, EVENT_TYPES } from './index.js';

const clock = fixedClock('2026-07-19T12:00:00.000Z');
const projectId = createId('project');

describe('createEvent', () => {
  it('builds a valid event that starts its own correlation', () => {
    const event = createEvent(clock, { type: 'project.created', projectId, actor: 'alice' });
    expect(eventSchema.safeParse(event).success).toBe(true);
    expect(event.correlationId).toBe(event.id);
    expect(event.redactionApplied).toBe(true);
  });

  it('threads correlation and causation ids', () => {
    const first = createEvent(clock, { type: 'session.started', projectId, actor: 'alice' });
    const second = createEvent(clock, {
      type: 'evidence.attached',
      projectId,
      actor: 'alice',
      correlationId: first.correlationId,
      causationId: first.id,
    });
    expect(second.correlationId).toBe(first.correlationId);
    expect(second.causationId).toBe(first.id);
  });

  it('rejects an unknown event type at the schema boundary', () => {
    expect(eventSchema.safeParse({ ...validBase(), type: 'nonsense' }).success).toBe(false);
  });

  it('round-trips through canonical JSON without loss', () => {
    const event = createEvent(clock, {
      type: 'observation.recorded',
      projectId,
      actor: 'alice',
      payload: { route: '/checkout', step: 2 },
      evidenceRefs: [createId('evidence')],
    });
    const restored = JSON.parse(canonicalJson(event));
    expect(eventSchema.parse(restored)).toEqual(event);
  });
});

describe('isEventType', () => {
  it('accepts every vocabulary term', () => {
    for (const type of EVENT_TYPES) expect(isEventType(type)).toBe(true);
  });
  it('rejects anything else', () => {
    expect(isEventType('made.up')).toBe(false);
    expect(isEventType(5)).toBe(false);
  });
});

function validBase() {
  const id = createId('event');
  return {
    id,
    schemaVersion: 1,
    timestamp: '2026-07-19T12:00:00.000Z',
    projectId,
    correlationId: id,
    actor: 'alice',
    payload: {},
    evidenceRefs: [],
    redactionApplied: true,
  };
}
