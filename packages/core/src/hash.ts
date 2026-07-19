import { createHash } from 'node:crypto';
import { canonicalJson } from './canonical-json.js';

/**
 * Content addressing. Evidence blobs and export manifests are identified by the
 * SHA-256 of their bytes, so identity and integrity are the same fact: if the
 * bytes change, the hash changes, and any reference to the old hash no longer
 * resolves.
 */

export type Sha256Hex = string & { readonly __sha256: true };

const SHA256_PATTERN = /^[0-9a-f]{64}$/;

export function sha256(bytes: Uint8Array | string): Sha256Hex {
  const hash = createHash('sha256');
  hash.update(bytes);
  return hash.digest('hex') as Sha256Hex;
}

/** Hash the canonical-JSON form of a value. Stable across machines and runs. */
export function hashCanonical(value: unknown): Sha256Hex {
  return sha256(canonicalJson(value));
}

export function isSha256Hex(value: unknown): value is Sha256Hex {
  return typeof value === 'string' && SHA256_PATTERN.test(value);
}

/** Constant-time equality for two hashes, tolerant of malformed input. */
export function hashesEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}
