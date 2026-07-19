import pino, { type Logger } from 'pino';

/**
 * Structured logging, local only. No transport ships logs anywhere by default;
 * this is a local-first tool and telemetry is opt-in elsewhere, never here.
 */

export type { Logger };

export interface LoggerOptions {
  readonly name: string;
  readonly level?: string;
}

export function createLogger(options: LoggerOptions): Logger {
  return pino({
    name: options.name,
    level: options.level ?? process.env.RELIC_LOG_LEVEL ?? 'info',
  });
}

/** A logger that discards everything. Useful in tests and quiet CLI modes. */
export function silentLogger(): Logger {
  return pino({ level: 'silent' });
}
