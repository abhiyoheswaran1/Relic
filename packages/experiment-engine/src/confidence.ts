import type { ConfidenceAssessment, ConfidenceBasis } from '@relic/domain';

/**
 * The confidence heuristic. This is a documented, deterministic function of the
 * basis, not a calibrated probability. It rewards reproduction and input
 * diversity, penalises contradictions heavily, and lifts a claim to high only
 * when a human has confirmed it or the evidence is both plentiful and clean. The
 * basis is always carried alongside the score so a reader can judge it directly.
 *
 * Design choices, stated so they are not mistaken for precision:
 * - A single observation is never "high"; one data point is a lead, not a fact.
 * - Any unresolved contradiction caps the level at "medium" at best.
 * - Human confirmation is the strongest signal and can reach "high" on its own.
 */
export function assessConfidence(basis: ConfidenceBasis): ConfidenceAssessment {
  const { successfulReproductions, distinctInputs, contradictions, humanConfirmed } = basis;

  // Evidence weight grows with reproductions and input diversity, with
  // diminishing returns, then contradictions subtract sharply.
  const reproWeight = Math.min(0.6, successfulReproductions * 0.12);
  const diversityWeight = Math.min(0.3, Math.max(0, distinctInputs - 1) * 0.1);
  const contradictionPenalty = Math.min(0.8, contradictions * 0.35);
  const humanBonus = humanConfirmed ? 0.4 : 0;

  const raw = reproWeight + diversityWeight + humanBonus - contradictionPenalty;
  const score = Math.max(0, Math.min(1, raw));

  let level: ConfidenceAssessment['level'];
  if (humanConfirmed && contradictions === 0) {
    level = 'high';
  } else if (contradictions > 0) {
    // An unresolved contradiction never reads as high.
    level = score >= 0.4 ? 'medium' : 'low';
  } else if (score >= 0.7 && successfulReproductions >= 4 && distinctInputs >= 3) {
    level = 'high';
  } else if (score >= 0.4) {
    level = 'medium';
  } else {
    level = 'low';
  }

  return { level, score: Number(score.toFixed(3)), basis };
}

/** Whether an inference is trustworthy enough to generate tests or code from. */
export function safeToGenerate(assessment: ConfidenceAssessment): boolean {
  return (
    assessment.basis.contradictions === 0 &&
    (assessment.basis.humanConfirmed || assessment.level === 'high')
  );
}
