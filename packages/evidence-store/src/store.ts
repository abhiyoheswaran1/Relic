import { existsSync, mkdirSync, readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import {
  sha256,
  hashesEqual,
  redactText,
  DEFAULT_REDACTION_CONFIG,
  RelicError,
  ok,
  err,
  type Sha256Hex,
  type RedactionConfig,
  type RedactionFinding,
  type Result,
} from '@relic/core';
import { isRedactableMediaType } from './media-types.js';

export interface RecordEvidenceInput {
  /** Raw bytes, or a string that will be encoded as UTF-8. */
  readonly content: Uint8Array | string;
  readonly mediaType: string;
  readonly redaction?: RedactionConfig;
}

export interface RecordedBlob {
  /** SHA-256 of the redacted bytes as stored — the content-addressed key. */
  readonly contentHash: Sha256Hex;
  readonly byteLength: number;
  readonly redaction: RedactionFinding[];
  readonly redactionApplied: boolean;
  /** True when identical bytes were already present; recording is idempotent. */
  readonly alreadyExisted: boolean;
}

/**
 * A content-addressed, write-once evidence store. Bytes are redacted before
 * they are hashed and written, so secrets never reach disk in the clear. The
 * SHA-256 of the stored bytes is both the identity and the integrity check:
 * reading verifies the bytes still hash to the key they were filed under.
 */
export class EvidenceStore {
  private readonly root: string;

  constructor(rootDir: string) {
    this.root = rootDir;
    mkdirSync(this.root, { recursive: true });
  }

  private pathFor(contentHash: string): string {
    const shard = contentHash.slice(0, 2);
    return join(this.root, 'ev', shard, contentHash);
  }

  /** Redact (when applicable), hash, and write once. Returns the manifest facts. */
  record(input: RecordEvidenceInput): RecordedBlob {
    const config = input.redaction ?? DEFAULT_REDACTION_CONFIG;
    const redactable = isRedactableMediaType(input.mediaType);

    let bytes: Uint8Array;
    let findings: RedactionFinding[] = [];
    let redactionApplied = false;

    if (redactable) {
      const text =
        typeof input.content === 'string'
          ? input.content
          : new TextDecoder('utf-8', { fatal: false }).decode(input.content);
      const result = redactText(text, config);
      bytes = new TextEncoder().encode(result.text);
      findings = result.findings;
      redactionApplied = true;
    } else {
      bytes =
        typeof input.content === 'string' ? new TextEncoder().encode(input.content) : input.content;
    }

    const contentHash = sha256(bytes);
    const target = this.pathFor(contentHash);

    let alreadyExisted = false;
    if (existsSync(target)) {
      alreadyExisted = true;
    } else {
      mkdirSync(join(this.root, 'ev', contentHash.slice(0, 2)), { recursive: true });
      try {
        // 'wx' fails if the file already exists — safe under concurrent writers.
        writeFileSync(target, bytes, { flag: 'wx' });
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
          alreadyExisted = true;
        } else {
          throw new RelicError(
            'IO_FAILED',
            'Failed to write evidence blob',
            { contentHash },
            {
              cause: error,
            },
          );
        }
      }
    }

    return {
      contentHash,
      byteLength: bytes.byteLength,
      redaction: findings,
      redactionApplied,
      alreadyExisted,
    };
  }

  /**
   * Write already-processed bytes verbatim, keyed by their own hash. Used by
   * import to restore evidence that was redacted when first recorded — it must
   * not pass through redaction again, but its integrity is still verified.
   */
  putVerified(bytes: Uint8Array): RecordedBlob {
    const contentHash = sha256(bytes);
    const target = this.pathFor(contentHash);
    let alreadyExisted = false;
    if (existsSync(target)) {
      alreadyExisted = true;
    } else {
      mkdirSync(join(this.root, 'ev', contentHash.slice(0, 2)), { recursive: true });
      try {
        writeFileSync(target, bytes, { flag: 'wx' });
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
          alreadyExisted = true;
        } else {
          throw new RelicError(
            'IO_FAILED',
            'Failed to write evidence blob',
            { contentHash },
            {
              cause: error,
            },
          );
        }
      }
    }
    return {
      contentHash,
      byteLength: bytes.byteLength,
      redaction: [],
      redactionApplied: false,
      alreadyExisted,
    };
  }

  has(contentHash: string): boolean {
    return existsSync(this.pathFor(contentHash));
  }

  /**
   * Read a blob and verify it still hashes to its key. A mismatch means the
   * stored bytes were corrupted or tampered with, which is an integrity error,
   * not a value the caller should silently accept.
   */
  read(contentHash: string): Uint8Array {
    const path = this.pathFor(contentHash);
    if (!existsSync(path)) {
      throw new RelicError('NOT_FOUND', 'Evidence blob not found', { contentHash });
    }
    const bytes = new Uint8Array(readFileSync(path));
    const actual = sha256(bytes);
    if (!hashesEqual(actual, contentHash)) {
      throw new RelicError('INTEGRITY_FAILED', 'Evidence blob failed integrity check', {
        expected: contentHash,
        actual,
      });
    }
    return bytes;
  }

  /** Verify a blob without returning its bytes. */
  verify(contentHash: string): Result<{ contentHash: string; byteLength: number }, RelicError> {
    const path = this.pathFor(contentHash);
    if (!existsSync(path)) {
      return err(new RelicError('NOT_FOUND', 'Evidence blob not found', { contentHash }));
    }
    const bytes = new Uint8Array(readFileSync(path));
    const actual = sha256(bytes);
    if (!hashesEqual(actual, contentHash)) {
      return err(
        new RelicError('INTEGRITY_FAILED', 'Evidence blob failed integrity check', {
          expected: contentHash,
          actual,
        }),
      );
    }
    return ok({ contentHash, byteLength: bytes.byteLength });
  }

  /** List every stored content hash. Order is unspecified. */
  list(): string[] {
    const base = join(this.root, 'ev');
    if (!existsSync(base)) return [];
    const hashes: string[] = [];
    for (const shard of readdirSync(base)) {
      for (const name of readdirSync(join(base, shard))) {
        hashes.push(name);
      }
    }
    return hashes;
  }
}
