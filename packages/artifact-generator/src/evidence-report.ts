import type { ProjectStore } from '@relic/storage';
import type { GeneratedArtifact } from './spec.js';

/**
 * The evidence report ties every claim to the evidence behind it and lists the
 * integrity status of every evidence object. It is the audit trail: a reader can
 * follow any conclusion back to the observations that support it, and confirm
 * that those observations are intact.
 */
export function generateEvidenceReport(store: ProjectStore): GeneratedArtifact {
  const project = store.getProject();
  const evidence = store.listEvidence();
  const inferences = store.listInferences();

  const verifications = evidence.map((e) => ({ e, v: store.verifyEvidence(e.id) }));
  const intact = verifications.filter((r) => r.v.ok).length;

  const lines: string[] = [
    `# Evidence report — ${project.name}`,
    '',
    '> Every claim below links to the evidence that supports it. Every evidence object is',
    '> content-addressed and its integrity is checked against its hash.',
    '',
    '## Integrity',
    '',
    `- Evidence objects: ${evidence.length}`,
    `- Intact: ${intact}`,
    `- Failed: ${evidence.length - intact}`,
    '',
  ];

  lines.push('## Claims and their evidence', '');
  if (inferences.length === 0) {
    lines.push('_No claims yet._', '');
  } else {
    for (const inference of inferences) {
      lines.push(`### ${inference.claim}`);
      lines.push('');
      lines.push(
        `- Status: ${inference.status}; confidence ${inference.confidence.level} (${inference.confidence.score})`,
      );
      lines.push(`- Supporting evidence: ${inference.supportingEvidence.length}`);
      for (const id of inference.supportingEvidence.slice(0, 20)) {
        const verified = store.verifyEvidence(id);
        lines.push(`  - \`${id}\` — ${verified.ok ? 'intact' : 'INTEGRITY FAILED'}`);
      }
      if (inference.contradictingEvidence.length > 0) {
        lines.push(`- Contradicting evidence: ${inference.contradictingEvidence.length}`);
      }
      lines.push('');
    }
  }

  lines.push('## Evidence index', '');
  lines.push('| ID | Kind | Media | Redactions | Integrity |');
  lines.push('| --- | --- | --- | --- | --- |');
  for (const { e, v } of verifications) {
    const redactions = e.redaction.reduce((n, f) => n + f.count, 0);
    lines.push(
      `| \`${e.id}\` | ${e.kind} | ${e.mediaType} | ${redactions} | ${v.ok ? 'intact' : 'FAILED'} |`,
    );
  }
  lines.push('');

  return {
    path: 'evidence-report.md',
    mediaType: 'text/markdown',
    content: lines.join('\n'),
    provenance: {
      generator: 'evidence-report',
      screens: 0,
      claims: inferences.length,
      confirmedClaims: inferences.filter((i) => i.humanConfirmed).length,
      evidenceReferenced: evidence.length,
    },
  };
}
