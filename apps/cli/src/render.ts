import { isRelicError } from '@relic/core';

/**
 * Output helpers. Every command can emit either human-readable text or, with
 * `--json`, a structured object for scripting. Errors always leave through one
 * path so exit codes and shapes stay consistent.
 */

export interface OutputOptions {
  json: boolean;
}

export function emit<T>(options: OutputOptions, data: T, human: (value: T) => string): void {
  if (options.json) {
    process.stdout.write(`${JSON.stringify(data, null, 2)}\n`);
  } else {
    process.stdout.write(`${human(data)}\n`);
  }
}

export function fail(options: OutputOptions, error: unknown): never {
  if (options.json) {
    const body = isRelicError(error)
      ? error.toJSON()
      : {
          name: 'Error',
          code: 'UNKNOWN',
          message: error instanceof Error ? error.message : String(error),
        };
    process.stderr.write(`${JSON.stringify({ ok: false, error: body }, null, 2)}\n`);
  } else {
    const prefix = isRelicError(error) ? `error [${error.code}]` : 'error';
    process.stderr.write(`${prefix}: ${error instanceof Error ? error.message : String(error)}\n`);
  }
  process.exit(1);
}

export function table(rows: string[][]): string {
  if (rows.length === 0) return '';
  const widths = rows[0]!.map((_, col) => Math.max(...rows.map((r) => (r[col] ?? '').length)));
  return rows
    .map((r) =>
      r
        .map((cell, col) => (cell ?? '').padEnd(widths[col]!))
        .join('  ')
        .trimEnd(),
    )
    .join('\n');
}
