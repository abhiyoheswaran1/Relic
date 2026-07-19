import { RelicError } from './errors.js';

/**
 * Schema versioning and migration. Every persisted aggregate and the project
 * store itself carry an integer schema version. A migration runner walks a
 * record from its stored version up to the current version by applying ordered,
 * pure steps. Shipping this from the start — even with a single version — means
 * later phases add aggregates and evolve shapes without breaking existing
 * projects.
 */

export interface MigrationStep<T = unknown> {
  /** The version this step upgrades *from*. It produces `from + 1`. */
  readonly from: number;
  readonly description: string;
  readonly migrate: (input: T) => T;
}

export interface MigrationPlan<T = unknown> {
  readonly name: string;
  readonly currentVersion: number;
  readonly steps: readonly MigrationStep<T>[];
}

/**
 * Migrate `record` from `fromVersion` to the plan's current version. Steps must
 * form a contiguous chain; a gap or a version ahead of the plan is an error,
 * not a silent pass-through.
 */
export function migrate<T>(plan: MigrationPlan<T>, fromVersion: number, record: T): T {
  if (fromVersion === plan.currentVersion) return record;

  if (fromVersion > plan.currentVersion) {
    throw new RelicError(
      'SCHEMA_MIGRATION_FAILED',
      `${plan.name}: stored version ${fromVersion} is newer than supported version ${plan.currentVersion}`,
      { name: plan.name, fromVersion, currentVersion: plan.currentVersion },
    );
  }

  let version = fromVersion;
  let value = record;
  while (version < plan.currentVersion) {
    const step = plan.steps.find((s) => s.from === version);
    if (!step) {
      throw new RelicError(
        'SCHEMA_MIGRATION_FAILED',
        `${plan.name}: no migration step from version ${version}`,
        { name: plan.name, missingFrom: version },
      );
    }
    value = step.migrate(value);
    version += 1;
  }
  return value;
}
