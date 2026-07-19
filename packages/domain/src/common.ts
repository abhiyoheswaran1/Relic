import { z } from 'zod';
import { isId, type IdKind } from '@relic/core';

/**
 * Building blocks shared by every aggregate. Zod schemas are the single source
 * of truth: the static type is inferred from the schema, so validation and
 * types can never drift apart.
 */

/** A Zod schema that accepts only a well-formed id of the given kind. */
export function idSchema<K extends IdKind>(kind: K) {
  return z.string().refine((value): boolean => isId(kind, value), {
    message: `Expected a ${kind} id`,
  });
}

/** ISO-8601 UTC timestamp. */
export const isoTimestamp = z.string().datetime({ offset: false });

/** Fields present on every persisted aggregate. */
export const auditFields = {
  createdAt: isoTimestamp,
  updatedAt: isoTimestamp,
};

/** SHA-256 hex, used to reference content-addressed evidence. */
export const sha256Hex = z.string().regex(/^[0-9a-f]{64}$/, 'Expected a SHA-256 hex digest');
