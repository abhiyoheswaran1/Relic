/**
 * Time is injected, never read ambiently. Every timestamp Relic records comes
 * from a Clock, so tests are deterministic and evidence timestamps are
 * explained by their source rather than by wall-clock chance.
 */

export interface Clock {
  /** Current time as an ISO-8601 string in UTC. */
  now(): string;
  /** Current time in epoch milliseconds. */
  epochMillis(): number;
}

export const systemClock: Clock = {
  now: () => new Date().toISOString(),
  epochMillis: () => Date.now(),
};

/** A clock fixed at a given instant, optionally advancing by a fixed step. */
export function fixedClock(start: string | number, stepMillis = 0): Clock {
  let current = typeof start === 'number' ? start : new Date(start).getTime();
  return {
    now(): string {
      const iso = new Date(current).toISOString();
      current += stepMillis;
      return iso;
    },
    epochMillis(): number {
      const value = current;
      current += stepMillis;
      return value;
    },
  };
}
