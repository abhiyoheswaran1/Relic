import { describe, it, expect } from 'vitest';
import { migrate, type MigrationPlan } from './schema-version.js';
import { isRelicError } from './errors.js';

interface Doc {
  schemaVersion: number;
  value: number;
}

const plan: MigrationPlan<Doc> = {
  name: 'doc',
  currentVersion: 3,
  steps: [
    { from: 1, description: 'double', migrate: (d) => ({ schemaVersion: 2, value: d.value * 2 }) },
    {
      from: 2,
      description: 'increment',
      migrate: (d) => ({ schemaVersion: 3, value: d.value + 1 }),
    },
  ],
};

describe('migrate', () => {
  it('applies the full chain in order', () => {
    const out = migrate(plan, 1, { schemaVersion: 1, value: 5 });
    expect(out).toEqual({ schemaVersion: 3, value: 11 });
  });

  it('is a no-op at the current version', () => {
    const doc = { schemaVersion: 3, value: 9 };
    expect(migrate(plan, 3, doc)).toBe(doc);
  });

  it('starts partway through the chain', () => {
    expect(migrate(plan, 2, { schemaVersion: 2, value: 10 })).toEqual({
      schemaVersion: 3,
      value: 11,
    });
  });

  it('rejects a version newer than supported', () => {
    try {
      migrate(plan, 4, { schemaVersion: 4, value: 0 });
      expect.unreachable();
    } catch (error) {
      expect(isRelicError(error) && error.code).toBe('SCHEMA_MIGRATION_FAILED');
    }
  });

  it('rejects a missing step in the chain', () => {
    const broken: MigrationPlan<Doc> = { name: 'broken', currentVersion: 3, steps: [] };
    expect(() => migrate(broken, 1, { schemaVersion: 1, value: 0 })).toThrow();
  });
});
