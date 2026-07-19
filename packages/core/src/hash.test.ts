import { describe, it, expect } from 'vitest';
import { sha256, hashCanonical, isSha256Hex, hashesEqual } from './hash.js';

describe('sha256', () => {
  it('matches the known vector for the empty string', () => {
    expect(sha256('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
  });

  it('matches the known vector for "abc"', () => {
    expect(sha256('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });

  it('recognises well-formed hashes', () => {
    expect(isSha256Hex(sha256('x'))).toBe(true);
    expect(isSha256Hex('nope')).toBe(false);
    expect(isSha256Hex('ABC')).toBe(false);
  });
});

describe('hashCanonical', () => {
  it('is stable across key order', () => {
    expect(hashCanonical({ a: 1, b: 2 })).toBe(hashCanonical({ b: 2, a: 1 }));
  });

  it('changes when content changes', () => {
    expect(hashCanonical({ a: 1 })).not.toBe(hashCanonical({ a: 2 }));
  });
});

describe('hashesEqual', () => {
  it('is true for equal hashes and false otherwise', () => {
    const h = sha256('abc');
    expect(hashesEqual(h, h)).toBe(true);
    expect(hashesEqual(h, sha256('abd'))).toBe(false);
    expect(hashesEqual(h, 'short')).toBe(false);
  });
});
