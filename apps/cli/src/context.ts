import { resolve } from 'node:path';
import { existsSync } from 'node:fs';
import { RelicError } from '@relic/core';
import { ProjectStore } from '@relic/storage';

/** Resolve the project directory from a CLI option, defaulting to the cwd. */
export function resolveProjectDir(option: string | undefined): string {
  return resolve(option ?? '.');
}

/** Open the project at `dir`, or fail with a clear message. */
export function openProject(dir: string): ProjectStore {
  if (!existsSync(resolve(dir, 'project.db'))) {
    throw new RelicError('NOT_FOUND', `No Relic project at ${dir}. Run "relic init" first.`, {
      dir,
    });
  }
  return ProjectStore.open(dir);
}
