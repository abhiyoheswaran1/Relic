import { ulid } from 'ulidx';

/**
 * Immutable, sortable identifiers. An id is a short type prefix, an underscore,
 * and a ULID: `proj_01JABCD...`. The prefix records what kind of thing the id
 * names; the ULID carries creation-time ordering without exposing a clock.
 */

export const ID_PREFIXES = {
  project: 'proj',
  target: 'tgt',
  fingerprint: 'fpr',
  authorisation: 'auth',
  policy: 'pol',
  session: 'ses',
  observation: 'obs',
  evidence: 'ev',
  event: 'evt',
  exportBundle: 'exp',
  hypothesis: 'hyp',
  experiment: 'expr',
  experimentRun: 'run',
  inference: 'inf',
  operation: 'op',
  invocation: 'inv',
  explorationRun: 'explr',
  queuedAction: 'qa',
  apiEndpoint: 'api',
} as const;

export type IdKind = keyof typeof ID_PREFIXES;
export type IdPrefix = (typeof ID_PREFIXES)[IdKind];

/** A branded id string. The brand is compile-time only. */
export type Id<K extends IdKind> = string & { readonly __idKind: K };

const ULID_PATTERN = /^[0-9A-HJKMNP-TV-Z]{26}$/;

/** Create a new id for the given kind. */
export function createId<K extends IdKind>(kind: K): Id<K> {
  return `${ID_PREFIXES[kind]}_${ulid()}` as Id<K>;
}

/** True when `value` is a well-formed id of the given kind. */
export function isId<K extends IdKind>(kind: K, value: unknown): value is Id<K> {
  if (typeof value !== 'string') return false;
  const prefix = ID_PREFIXES[kind];
  if (!value.startsWith(`${prefix}_`)) return false;
  const rest = value.slice(prefix.length + 1);
  return ULID_PATTERN.test(rest);
}

/** Assert and narrow an id, throwing when it does not match the kind. */
export function assertId<K extends IdKind>(kind: K, value: unknown): Id<K> {
  if (!isId(kind, value)) {
    throw new TypeError(`Expected a ${kind} id, received: ${String(value)}`);
  }
  return value;
}
