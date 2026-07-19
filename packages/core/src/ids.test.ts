import { describe, it, expect } from 'vitest';
import { createId, isId, assertId } from './ids.js';

describe('ids', () => {
  it('creates ids with the right prefix that validate as their kind', () => {
    const id = createId('project');
    expect(id.startsWith('proj_')).toBe(true);
    expect(isId('project', id)).toBe(true);
  });

  it('does not confuse kinds', () => {
    const id = createId('evidence');
    expect(isId('evidence', id)).toBe(true);
    expect(isId('project', id)).toBe(false);
  });

  it('rejects malformed values', () => {
    expect(isId('project', 'proj_notulid')).toBe(false);
    expect(isId('project', 'proj_')).toBe(false);
    expect(isId('project', 42)).toBe(false);
    expect(isId('project', null)).toBe(false);
  });

  it('generates distinct ids', () => {
    const ids = new Set(Array.from({ length: 1000 }, () => createId('event')));
    expect(ids.size).toBe(1000);
  });

  it('assertId throws on the wrong kind', () => {
    const id = createId('target');
    expect(() => assertId('session', id)).toThrow();
    expect(assertId('target', id)).toBe(id);
  });
});
