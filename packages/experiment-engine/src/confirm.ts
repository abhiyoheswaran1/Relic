import { type Clock, systemClock, RelicError } from '@relic/core';
import type { Inference } from '@relic/domain';
import type { ProjectStore } from '@relic/storage';
import { assessConfidence } from './confidence.js';

/**
 * Human confirmation. A person can affirm or reject an inference. Confirmation
 * is recorded in the basis and re-runs the confidence assessment, so a
 * human-confirmed claim reads as high and survives later automated re-runs.
 * Rejection marks the inference contradicted and drops its confidence, and it is
 * never silently overwritten by a subsequent experiment.
 */
export function confirmInference(
  store: ProjectStore,
  inferenceId: string,
  affirm: boolean,
  clock: Clock = systemClock,
): Inference {
  const existing = store.getInference(inferenceId);
  if (existing.status === 'stale') {
    throw new RelicError(
      'CONFLICT',
      'Cannot confirm a stale inference; re-run its experiment first',
      {
        inferenceId,
      },
    );
  }

  const basis = { ...existing.confidence.basis, humanConfirmed: affirm };
  if (!affirm) {
    basis.contradictions += 1;
  }
  const confidence = assessConfidence(basis);

  return store.saveInference({
    ...existing,
    status: affirm ? 'human-confirmed' : 'contradicted',
    humanConfirmed: affirm,
    confidence,
    safeToGenerate: affirm && confidence.basis.contradictions === 0,
    lastConfirmedAt: clock.now(),
    updatedAt: clock.now(),
  });
}
