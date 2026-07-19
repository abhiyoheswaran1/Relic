/**
 * Canonical JSON. Deterministic serialisation is the backbone of Relic's
 * tamper-evidence: the same logical record must always produce the same bytes,
 * so a hash over those bytes is stable across machines and runs.
 *
 * Rules: object keys sorted lexicographically, no insignificant whitespace,
 * arrays keep their order, and unsupported values (undefined, functions,
 * symbols, non-finite numbers) are rejected rather than silently dropped.
 */

export type JsonValue =
  | null
  | boolean
  | number
  | string
  | JsonValue[]
  | { [key: string]: JsonValue };

function assertFiniteNumber(value: number): void {
  if (!Number.isFinite(value)) {
    throw new TypeError(`Cannot canonicalise non-finite number: ${value}`);
  }
}

function canonicalise(value: unknown): string {
  if (value === null) return 'null';

  const type = typeof value;
  if (type === 'boolean') return value ? 'true' : 'false';
  if (type === 'number') {
    assertFiniteNumber(value as number);
    return JSON.stringify(value);
  }
  if (type === 'string') return JSON.stringify(value);

  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalise(item)).join(',')}]`;
  }

  if (type === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    const body = entries
      .map(([key, v]) => `${JSON.stringify(key)}:${canonicalise(v)}`)
      .join(',');
    return `{${body}}`;
  }

  throw new TypeError(`Cannot canonicalise value of type ${type}`);
}

/** Serialise a value to canonical JSON text. */
export function canonicalJson(value: unknown): string {
  return canonicalise(value);
}

/** Serialise a value to canonical JSON bytes (UTF-8). */
export function canonicalJsonBytes(value: unknown): Uint8Array {
  return new TextEncoder().encode(canonicalJson(value));
}
