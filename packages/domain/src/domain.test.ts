import { describe, it, expect } from 'vitest';
import { createId } from '@relic/core';
import {
  archaeologyProjectSchema,
  targetSchema,
  evidenceObjectSchema,
  sessionSchema,
  AGGREGATE_VERSIONS,
} from './index.js';

const now = '2026-07-19T12:00:00.000Z';

describe('domain schemas', () => {
  it('accepts a valid project and rejects a bad id', () => {
    const project = {
      id: createId('project'),
      schemaVersion: 1,
      name: 'Example CRM',
      relicVersion: '0.0.0',
      createdAt: now,
      updatedAt: now,
    };
    expect(archaeologyProjectSchema.parse(project)).toEqual(project);
    expect(archaeologyProjectSchema.safeParse({ ...project, id: 'not-an-id' }).success).toBe(false);
  });

  it('rejects a target whose id is actually a project id', () => {
    const bad = {
      id: createId('project'),
      schemaVersion: 1,
      projectId: createId('project'),
      name: 'API',
      kind: 'http-api',
      environment: 'staging',
      createdAt: now,
      updatedAt: now,
    };
    expect(targetSchema.safeParse(bad).success).toBe(false);
  });

  it('requires a valid content hash on evidence', () => {
    const base = {
      id: createId('evidence'),
      schemaVersion: 1,
      projectId: createId('project'),
      kind: 'note',
      mediaType: 'text/plain',
      byteLength: 3,
      redaction: [],
      redactionApplied: true,
      capturedAt: now,
    };
    expect(evidenceObjectSchema.safeParse({ ...base, contentHash: 'a'.repeat(64) }).success).toBe(
      true,
    );
    expect(evidenceObjectSchema.safeParse({ ...base, contentHash: 'xyz' }).success).toBe(false);
  });

  it('rejects an unknown session kind', () => {
    const bad = {
      id: createId('session'),
      schemaVersion: 1,
      projectId: createId('project'),
      targetId: createId('target'),
      kind: 'telepathy',
      status: 'open',
      actor: 'alice',
      startedAt: now,
      createdAt: now,
      updatedAt: now,
    };
    expect(sessionSchema.safeParse(bad).success).toBe(false);
  });

  it('every aggregate reports a positive current version', () => {
    for (const version of Object.values(AGGREGATE_VERSIONS)) {
      expect(version).toBeGreaterThanOrEqual(1);
    }
  });
});
