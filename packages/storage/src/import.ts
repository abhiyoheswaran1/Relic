import { DatabaseSync } from 'node:sqlite';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { canonicalJson, sha256, hashesEqual, RelicError } from '@relic/core';
import { EvidenceStore } from '@relic/evidence-store';
import { ProjectStore } from './project-store.js';
import { SCHEMA_DDL, STORE_SCHEMA_VERSION, RELIC_VERSION } from './schema.js';
import { exportBundleSchema, computeManifestHash, type ExportBundle } from './export.js';

/**
 * Import reconstructs a project from an export bundle into a new directory. It
 * treats the bundle as untrusted input: the structure is schema-validated, the
 * manifest hash must match, and every blob must hash to the content id it claims
 * before anything is written. A failure is a rejection, never a repair.
 */
export function importProject(
  input: unknown,
  targetDir: string,
  options: { force?: boolean } = {},
): ProjectStore {
  const parsed = exportBundleSchema.safeParse(input);
  if (!parsed.success) {
    throw new RelicError('IMPORT_REJECTED', 'Export bundle is malformed', {
      issues: parsed.error.issues
        .slice(0, 10)
        .map((i) => ({ path: i.path.join('.'), message: i.message })),
    });
  }
  const bundle: ExportBundle = parsed.data;

  // Integrity: the manifest hash must cover the exact body presented.
  const { manifestHash, ...body } = bundle;
  const recomputed = computeManifestHash(body);
  if (!hashesEqual(recomputed, manifestHash)) {
    throw new RelicError('IMPORT_REJECTED', 'Export manifest hash does not match its contents', {
      declared: manifestHash,
      computed: recomputed,
    });
  }

  // Integrity: every blob must hash to its declared content id.
  const blobBytes = new Map<string, Uint8Array>();
  for (const blob of bundle.blobs) {
    const bytes = new Uint8Array(Buffer.from(blob.base64, 'base64'));
    const actual = sha256(bytes);
    if (!hashesEqual(actual, blob.contentHash)) {
      throw new RelicError('IMPORT_REJECTED', 'A blob does not match its content hash', {
        declared: blob.contentHash,
        computed: actual,
      });
    }
    blobBytes.set(blob.contentHash, bytes);
  }

  // Completeness: every referenced evidence blob must be present.
  for (const evidence of bundle.evidence) {
    if (!blobBytes.has(evidence.contentHash)) {
      throw new RelicError('IMPORT_REJECTED', 'Evidence references a missing blob', {
        evidenceId: evidence.id,
        contentHash: evidence.contentHash,
      });
    }
  }

  if (!options.force && existsSync(join(targetDir, 'project.db'))) {
    throw new RelicError('ALREADY_EXISTS', 'A Relic project already exists at the target', {
      targetDir,
    });
  }
  mkdirSync(targetDir, { recursive: true });

  const db = new DatabaseSync(join(targetDir, 'project.db'));
  db.exec(SCHEMA_DDL);

  const setMeta = db.prepare(
    'INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
  );
  setMeta.run('store_schema_version', String(STORE_SCHEMA_VERSION));
  setMeta.run('relic_version', RELIC_VERSION);
  setMeta.run('project_id', bundle.project.id);

  const p = bundle.project;
  db.prepare(
    'INSERT INTO projects (id, schema_version, data, created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
  ).run(p.id, p.schemaVersion, canonicalJson(p), p.createdAt, p.updatedAt);

  if (bundle.authorisation) {
    const a = bundle.authorisation;
    db.prepare(
      'INSERT INTO authorisations (id, project_id, schema_version, data) VALUES (?, ?, ?, ?)',
    ).run(a.id, a.projectId, a.schemaVersion, canonicalJson(a));
  }

  const pol = bundle.policy;
  db.prepare('INSERT INTO policies (id, project_id, schema_version, data) VALUES (?, ?, ?, ?)').run(
    pol.id,
    pol.projectId,
    pol.schemaVersion,
    canonicalJson(pol),
  );

  for (const t of bundle.targets) {
    db.prepare(
      'INSERT INTO targets (id, project_id, schema_version, data) VALUES (?, ?, ?, ?)',
    ).run(t.id, t.projectId, t.schemaVersion, canonicalJson(t));
  }
  for (const s of bundle.sessions) {
    db.prepare(
      'INSERT INTO sessions (id, project_id, schema_version, data) VALUES (?, ?, ?, ?)',
    ).run(s.id, s.projectId, s.schemaVersion, canonicalJson(s));
  }
  for (const o of bundle.observations) {
    db.prepare(
      'INSERT INTO observations (id, project_id, session_id, schema_version, data) VALUES (?, ?, ?, ?, ?)',
    ).run(o.id, o.projectId, o.sessionId, o.schemaVersion, canonicalJson(o));
  }
  for (const e of bundle.evidence) {
    db.prepare(
      'INSERT INTO evidence (id, project_id, content_hash, schema_version, data) VALUES (?, ?, ?, ?, ?)',
    ).run(e.id, e.projectId, e.contentHash, e.schemaVersion, canonicalJson(e));
  }
  for (const h of bundle.hypotheses) {
    db.prepare(
      'INSERT INTO hypotheses (id, project_id, schema_version, data) VALUES (?, ?, ?, ?)',
    ).run(h.id, h.projectId, h.schemaVersion, canonicalJson(h));
  }
  for (const ex of bundle.experiments) {
    db.prepare(
      'INSERT INTO experiments (id, project_id, hypothesis_id, schema_version, data) VALUES (?, ?, ?, ?, ?)',
    ).run(ex.id, ex.projectId, ex.hypothesisId, ex.schemaVersion, canonicalJson(ex));
  }
  for (const run of bundle.experimentRuns) {
    db.prepare(
      'INSERT INTO experiment_runs (id, project_id, experiment_id, schema_version, ran_at, data) VALUES (?, ?, ?, ?, ?, ?)',
    ).run(
      run.id,
      run.projectId,
      run.experimentId,
      run.schemaVersion,
      run.ranAt,
      canonicalJson(run),
    );
  }
  for (const inf of bundle.inferences) {
    db.prepare(
      'INSERT INTO inferences (id, project_id, schema_version, data) VALUES (?, ?, ?, ?)',
    ).run(inf.id, inf.projectId, inf.schemaVersion, canonicalJson(inf));
  }
  for (const op of bundle.operations) {
    db.prepare(
      'INSERT INTO operations (id, project_id, target_id, name, schema_version, data) VALUES (?, ?, ?, ?, ?, ?)',
    ).run(op.id, op.projectId, op.targetId, op.name, op.schemaVersion, canonicalJson(op));
  }
  for (const inv of bundle.invocations) {
    db.prepare(
      'INSERT INTO invocations (id, project_id, operation_id, schema_version, ran_at, data) VALUES (?, ?, ?, ?, ?, ?)',
    ).run(inv.id, inv.projectId, inv.operationId, inv.schemaVersion, inv.ranAt, canonicalJson(inv));
  }
  for (const run of bundle.explorationRuns) {
    db.prepare(
      'INSERT INTO exploration_runs (id, project_id, target_id, schema_version, started_at, data) VALUES (?, ?, ?, ?, ?, ?)',
    ).run(
      run.id,
      run.projectId,
      run.targetId,
      run.schemaVersion,
      run.startedAt,
      canonicalJson(run),
    );
  }
  for (const ep of bundle.apiEndpoints) {
    db.prepare(
      'INSERT INTO api_endpoints (id, project_id, target_id, method, path_template, schema_version, data) VALUES (?, ?, ?, ?, ?, ?, ?)',
    ).run(
      ep.id,
      ep.projectId,
      ep.targetId,
      ep.method,
      ep.pathTemplate,
      ep.schemaVersion,
      canonicalJson(ep),
    );
  }
  for (const ev of bundle.events) {
    db.prepare(
      'INSERT INTO events (id, project_id, schema_version, timestamp, data) VALUES (?, ?, ?, ?, ?)',
    ).run(ev.id, ev.projectId, ev.schemaVersion, ev.timestamp, canonicalJson(ev));
  }
  db.close();

  // Restore evidence bytes verbatim (already redacted at capture time).
  const evidenceStore = new EvidenceStore(join(targetDir, 'evidence'));
  for (const [, bytes] of blobBytes) {
    evidenceStore.putVerified(bytes);
  }

  writeFileSync(
    join(targetDir, 'relic.json'),
    `${JSON.stringify(
      {
        format: 'relic-project',
        storeSchemaVersion: STORE_SCHEMA_VERSION,
        relicVersion: RELIC_VERSION,
        projectId: bundle.project.id,
        createdAt: bundle.project.createdAt,
        importedFrom: 'relic-export',
      },
      null,
      2,
    )}\n`,
  );

  return ProjectStore.open(targetDir);
}
