import type { InferredSchema } from '@relic/domain';

/**
 * Infer a small JSON schema from observed values, and merge schemas across
 * multiple observations. This is the deterministic core of API archaeology: two
 * observations of the same endpoint produce the same merged schema regardless of
 * order, an optional field (present in one response, absent in another) is
 * correctly marked not-required, and a field that is sometimes null is marked
 * nullable rather than losing its type.
 */

export function inferSchema(value: unknown): InferredSchema {
  if (value === null) return { type: 'null', nullable: true };
  if (Array.isArray(value)) {
    let items: InferredSchema = { type: 'unknown' };
    for (const element of value) {
      items =
        items.type === 'unknown' ? inferSchema(element) : mergeSchema(items, inferSchema(element));
    }
    return { type: 'array', items };
  }
  const t = typeof value;
  if (t === 'object') {
    const properties: Record<string, InferredSchema> = {};
    const required: string[] = [];
    for (const [key, v] of Object.entries(value as Record<string, unknown>)) {
      properties[key] = inferSchema(v);
      required.push(key);
    }
    return { type: 'object', properties, required: required.sort() };
  }
  if (t === 'boolean') return { type: 'boolean' };
  if (t === 'number') return { type: Number.isInteger(value) ? 'integer' : 'number' };
  if (t === 'string') return { type: 'string' };
  return { type: 'unknown' };
}

/** Merge two schemas into one that describes values matching either. */
export function mergeSchema(a: InferredSchema, b: InferredSchema): InferredSchema {
  if (a.type === 'unknown') return b;
  if (b.type === 'unknown') return a;

  // null merges into the other type as nullable.
  if (a.type === 'null') return { ...b, nullable: true };
  if (b.type === 'null') return { ...a, nullable: true };

  // integer and number unify to number.
  if (
    (a.type === 'integer' && b.type === 'number') ||
    (a.type === 'number' && b.type === 'integer')
  ) {
    return { type: 'number', ...(a.nullable || b.nullable ? { nullable: true } : {}) };
  }

  const nullable = a.nullable || b.nullable;

  if (a.type !== b.type) {
    // Divergent types: fall back to unknown but preserve nullability.
    return { type: 'unknown', ...(nullable ? { nullable: true } : {}) };
  }

  if (a.type === 'object' && b.type === 'object') {
    const keys = new Set([...Object.keys(a.properties ?? {}), ...Object.keys(b.properties ?? {})]);
    const properties: Record<string, InferredSchema> = {};
    const required: string[] = [];
    for (const key of [...keys].sort()) {
      const pa = a.properties?.[key];
      const pb = b.properties?.[key];
      properties[key] = pa && pb ? mergeSchema(pa, pb) : (pa ?? pb)!;
      // Required only if present (and required) in both.
      const inA = a.required?.includes(key) ?? false;
      const inB = b.required?.includes(key) ?? false;
      if (inA && inB) required.push(key);
    }
    return { type: 'object', properties, required, ...(nullable ? { nullable: true } : {}) };
  }

  if (a.type === 'array' && b.type === 'array') {
    const items =
      a.items && b.items
        ? mergeSchema(a.items, b.items)
        : (a.items ?? b.items ?? { type: 'unknown' });
    return { type: 'array', items, ...(nullable ? { nullable: true } : {}) };
  }

  return { type: a.type, ...(nullable ? { nullable: true } : {}) };
}

/** Merge a list of schemas; returns unknown for an empty list. */
export function mergeAll(schemas: InferredSchema[]): InferredSchema {
  return schemas.reduce<InferredSchema>((acc, s) => mergeSchema(acc, s), { type: 'unknown' });
}
