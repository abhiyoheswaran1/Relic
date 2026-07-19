import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isRelicError } from '@relic/core';
import { EvidenceStore } from './index.js';

let dir: string;
let store: EvidenceStore;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'relic-evidence-'));
  store = new EvidenceStore(dir);
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

const decode = (b: Uint8Array) => new TextDecoder().decode(b);

describe('EvidenceStore', () => {
  it('redacts text before storing and never writes the secret to disk', () => {
    const recorded = store.record({
      content: '{"password":"hunter2super","route":"/login"}',
      mediaType: 'application/json',
    });
    expect(recorded.redactionApplied).toBe(true);
    expect(recorded.redaction.some((f) => f.ruleId === 'password-field')).toBe(true);

    const bytes = store.read(recorded.contentHash);
    expect(decode(bytes)).not.toContain('hunter2super');
    expect(decode(bytes)).toContain('/login');
  });

  it('is content-addressed and idempotent', () => {
    const a = store.record({ content: 'same bytes', mediaType: 'text/plain' });
    const b = store.record({ content: 'same bytes', mediaType: 'text/plain' });
    expect(a.contentHash).toBe(b.contentHash);
    expect(a.alreadyExisted).toBe(false);
    expect(b.alreadyExisted).toBe(true);
    expect(store.list()).toEqual([a.contentHash]);
  });

  it('does not redact binary media and marks it accordingly', () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const recorded = store.record({ content: png, mediaType: 'image/png' });
    expect(recorded.redactionApplied).toBe(false);
    expect(recorded.redaction).toEqual([]);
    expect(store.read(recorded.contentHash)).toEqual(png);
  });

  it('verifies intact blobs', () => {
    const recorded = store.record({ content: 'evidence', mediaType: 'text/plain' });
    const result = store.verify(recorded.contentHash);
    expect(result.ok).toBe(true);
  });

  it('detects tampering on verify and read', () => {
    const recorded = store.record({ content: 'evidence', mediaType: 'text/plain' });
    const path = join(dir, 'ev', recorded.contentHash.slice(0, 2), recorded.contentHash);
    writeFileSync(path, 'tampered');

    const verified = store.verify(recorded.contentHash);
    expect(verified.ok).toBe(false);
    if (!verified.ok) expect(verified.error.code).toBe('INTEGRITY_FAILED');

    try {
      store.read(recorded.contentHash);
      expect.unreachable();
    } catch (error) {
      expect(isRelicError(error) && error.code).toBe('INTEGRITY_FAILED');
    }
  });

  it('reports missing blobs as not found', () => {
    const missing = 'a'.repeat(64);
    expect(store.has(missing)).toBe(false);
    const result = store.verify(missing);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('NOT_FOUND');
  });
});
