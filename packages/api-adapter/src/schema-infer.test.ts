import { describe, it, expect } from 'vitest';
import { inferSchema, mergeSchema, mergeAll } from './schema-infer.js';

describe('inferSchema', () => {
  it('infers object shape with required keys', () => {
    expect(inferSchema({ id: 1, name: 'x' })).toEqual({
      type: 'object',
      properties: { id: { type: 'integer' }, name: { type: 'string' } },
      required: ['id', 'name'],
    });
  });

  it('distinguishes integer from number', () => {
    expect(inferSchema(3).type).toBe('integer');
    expect(inferSchema(3.5).type).toBe('number');
  });

  it('infers array element schema', () => {
    expect(inferSchema([1, 2, 3])).toEqual({ type: 'array', items: { type: 'integer' } });
  });
});

describe('mergeSchema', () => {
  it('marks a field optional when absent in one observation', () => {
    const a = inferSchema({ id: 1, email: 'x' });
    const b = inferSchema({ id: 2 });
    const merged = mergeSchema(a, b);
    expect(merged.type).toBe('object');
    expect(merged.required).toEqual(['id']); // email seen only once
    expect(merged.properties?.email?.type).toBe('string');
  });

  it('marks a field nullable when null in one observation', () => {
    const merged = mergeSchema(inferSchema({ x: 'a' }), inferSchema({ x: null }));
    expect(merged.properties?.x?.nullable).toBe(true);
    expect(merged.properties?.x?.type).toBe('string');
  });

  it('unifies integer and number to number', () => {
    expect(mergeSchema(inferSchema(1), inferSchema(2.5)).type).toBe('number');
  });

  it('is order-independent', () => {
    const a = inferSchema({ id: 1, name: 'x' });
    const b = inferSchema({ id: 2, tag: 'y' });
    expect(mergeSchema(a, b)).toEqual(mergeSchema(b, a));
  });

  it('mergeAll folds a list', () => {
    const merged = mergeAll([
      inferSchema({ a: 1 }),
      inferSchema({ a: 2, b: 't' }),
      inferSchema({ a: 3 }),
    ]);
    expect(merged.required).toEqual(['a']);
    expect(Object.keys(merged.properties ?? {}).sort()).toEqual(['a', 'b']);
  });
});
