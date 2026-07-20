import { createId, type Clock } from '@relic/core';
import {
  type Experiment,
  type ExperimentRun,
  type Hypothesis,
  type Inference,
  type ConfidenceAssessment,
  type ConfidenceBasis,
  type InferenceStatus,
  type HypothesisStatus,
  INFERENCE_SCHEMA_VERSION,
} from '@relic/domain';
import type { ProjectStore } from '@relic/storage';

/**
 * Turning experiment runs into a hypothesis verdict and an evidence-backed
 * inference. The basis is accumulated across every run for the hypothesis, so a
 * conclusion strengthens with reproduction and weakens with contradiction. The
 * inference keeps its supporting and contradicting evidence and its alternative
 * explanations, and it is only marked safe-to-generate when the confidence rule
 * says so — never on plausibility alone.
 */

/** Update the hypothesis status from the latest run and the run history. */
export function updateHypothesisFromRun(
  store: ProjectStore,
  experiment: Experiment,
  run: ExperimentRun,
): Hypothesis {
  const hypothesis = store.getHypothesis(experiment.hypothesisId);
  const runs = store.listExperimentRuns(experiment.id);

  const anyContradiction = runs.some((r) => r.contradictions > 0);
  const anyDiffers = runs.some((r) => r.differsAcrossVariations);
  const allAgreeNoEffect =
    runs.length > 0 && runs.every((r) => !r.differsAcrossVariations && r.contradictions === 0);

  let status: HypothesisStatus;
  if (anyContradiction) {
    status = 'inconclusive';
  } else if (anyDiffers) {
    // The variable had an effect — the hypothesis of an effect is supported.
    status = 'supported';
  } else if (allAgreeNoEffect) {
    status = 'refuted';
  } else {
    status = 'open';
  }

  return store.saveHypothesis({ ...hypothesis, status, updatedAt: run.ranAt });
}

export interface InferenceDeps {
  assessConfidence: (basis: ConfidenceBasis) => ConfidenceAssessment;
  safeToGenerate: (assessment: ConfidenceAssessment) => boolean;
  clock: Clock;
}

/** Build or update the inference for a hypothesis from all its runs. */
export function buildInferenceFromRun(
  store: ProjectStore,
  experiment: Experiment,
  hypothesis: Hypothesis,
  _latestRun: ExperimentRun,
  deps: InferenceDeps,
): Inference {
  const runs = store.listExperimentRuns(experiment.id);

  // Reproductions: runs whose result agreed with the majority direction.
  const effectRuns = runs.filter((r) => r.differsAcrossVariations && r.contradictions === 0);
  const noEffectRuns = runs.filter((r) => !r.differsAcrossVariations && r.contradictions === 0);
  const contradictionRuns = runs.filter((r) => r.contradictions > 0);

  const supportsEffect = effectRuns.length >= noEffectRuns.length;
  const successfulReproductions = supportsEffect ? effectRuns.length : noEffectRuns.length;
  const distinctInputs = new Set(experiment.variations).size;

  const basis: ConfidenceBasis = {
    successfulReproductions,
    distinctInputs,
    contradictions: contradictionRuns.length + runs.reduce((n, r) => n + r.contradictions, 0),
    humanConfirmed: false,
  };

  const existing = store.listInferences().find((i) => i.hypothesisId === hypothesis.id);

  // Preserve a human confirmation across re-runs.
  if (existing?.humanConfirmed) basis.humanConfirmed = true;

  const confidence = deps.assessConfidence(basis);

  let status: InferenceStatus;
  if (existing?.humanConfirmed) {
    status = 'human-confirmed';
  } else if (basis.contradictions > 0) {
    status = 'contradicted';
  } else if (supportsEffect && effectRuns.length > 0) {
    status = 'inferred';
  } else if (noEffectRuns.length > 0) {
    status = 'inferred';
  } else {
    status = 'hypothesised';
  }

  const claim = supportsEffect
    ? `"${experiment.variable}" affects "${hypothesis.outcome}"`
    : `"${experiment.variable}" does not affect "${hypothesis.outcome}"`;

  const supportingEvidence = (supportsEffect ? effectRuns : noEffectRuns).flatMap((r) =>
    r.outcomes.flatMap((o) => o.evidenceRefs),
  );
  const contradictingEvidence = (supportsEffect ? noEffectRuns : effectRuns)
    .concat(contradictionRuns)
    .flatMap((r) => r.outcomes.flatMap((o) => o.evidenceRefs));

  const now = deps.clock.now();
  const inference: Inference = {
    id: existing?.id ?? createId('inference'),
    schemaVersion: INFERENCE_SCHEMA_VERSION,
    projectId: experiment.projectId,
    hypothesisId: hypothesis.id,
    claim,
    type: 'input-affects-outcome',
    status,
    confidence,
    supportingEvidence: [...new Set(supportingEvidence)],
    contradictingEvidence: [...new Set(contradictingEvidence)],
    alternativeExplanations: buildAlternatives(supportsEffect, basis.contradictions > 0),
    experimentCount: runs.length,
    firstObservedAt: existing?.firstObservedAt ?? now,
    lastConfirmedAt: now,
    humanConfirmed: Boolean(existing?.humanConfirmed),
    safeToGenerate: deps.safeToGenerate(confidence),
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
  };

  return store.saveInference(inference);
}

function buildAlternatives(supportsEffect: boolean, contradicted: boolean): string[] {
  const alternatives: string[] = [];
  if (supportsEffect) {
    alternatives.push(
      'The observed difference could be caused by a variable that co-varies with the one changed.',
    );
    alternatives.push(
      'The signal projection may capture incidental rendering differences rather than a behavioural rule.',
    );
  } else {
    alternatives.push('The variable may affect an outcome the current signal does not capture.');
    alternatives.push('The variations tried may not span the range where an effect appears.');
  }
  if (contradicted) {
    alternatives.push(
      'Inconsistent repeats suggest non-determinism (time, session state, or randomised content).',
    );
  }
  return alternatives;
}
