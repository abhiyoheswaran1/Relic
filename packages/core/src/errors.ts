/**
 * Typed errors. Every Relic error carries a stable machine-readable `code` so
 * the CLI, daemon, and tests can branch on failure kind without string
 * matching. `details` holds structured, already-redacted context.
 */

export type RelicErrorCode =
  | 'VALIDATION_FAILED'
  | 'NOT_FOUND'
  | 'ALREADY_EXISTS'
  | 'AUTHORISATION_REQUIRED'
  | 'POLICY_DENIED'
  | 'INTEGRITY_FAILED'
  | 'SCHEMA_MIGRATION_FAILED'
  | 'IO_FAILED'
  | 'IMPORT_REJECTED'
  | 'CONFLICT';

export class RelicError extends Error {
  readonly code: RelicErrorCode;
  readonly details: Readonly<Record<string, unknown>>;

  constructor(
    code: RelicErrorCode,
    message: string,
    details: Record<string, unknown> = {},
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.name = 'RelicError';
    this.code = code;
    this.details = Object.freeze({ ...details });
  }

  toJSON(): {
    name: string;
    code: RelicErrorCode;
    message: string;
    details: Record<string, unknown>;
  } {
    return {
      name: this.name,
      code: this.code,
      message: this.message,
      details: { ...this.details },
    };
  }
}

export function isRelicError(value: unknown): value is RelicError {
  return value instanceof RelicError;
}
