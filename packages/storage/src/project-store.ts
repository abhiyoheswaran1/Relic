import { DatabaseSync } from 'node:sqlite';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  createId,
  canonicalJson,
  hashCanonical,
  migrate,
  RelicError,
  systemClock,
  type Clock,
} from '@relic/core';
import {
  archaeologyProjectSchema,
  targetSchema,
  sessionSchema,
  observationSchema,
  evidenceObjectSchema,
  DOMAIN_MIGRATIONS,
  PROJECT_SCHEMA_VERSION,
  TARGET_SCHEMA_VERSION,
  SESSION_SCHEMA_VERSION,
  OBSERVATION_SCHEMA_VERSION,
  EVIDENCE_SCHEMA_VERSION,
  hypothesisSchema,
  experimentSchema,
  experimentRunSchema,
  inferenceSchema,
  semanticOperationSchema,
  operationInvocationSchema,
  explorationRunSchema,
  apiEndpointSchema,
  type ArchaeologyProject,
  type Target,
  type TargetKind,
  type TargetEnvironment,
  type Session,
  type SessionKind,
  type Observation,
  type EvidenceObject,
  type EvidenceKind,
  type Hypothesis,
  type Experiment,
  type ExperimentRun,
  type Inference,
  type SemanticOperation,
  type OperationInvocation,
  type ExplorationRun,
  type ApiEndpoint,
} from '@relic/domain';
import {
  authorisationDeclarationSchema,
  explorationPolicySchema,
  defaultExplorationPolicy,
  permitsTargetWork,
  AUTHORISATION_SCHEMA_VERSION,
  type AuthorisationDeclaration,
  type ExplorationPolicy,
} from '@relic/policy';
import { createEvent, eventSchema, type RelicEvent, type EventType } from '@relic/events';
import { EvidenceStore } from '@relic/evidence-store';
import { SCHEMA_DDL, STORE_SCHEMA_VERSION, RELIC_VERSION } from './schema.js';

interface Row {
  schema_version: number;
  data: string;
}

export interface CreateProjectInput {
  name: string;
  description?: string;
}

export interface DeclareAuthorisationInput {
  targetName: string;
  owner: string;
  authorisedBy: string;
  environment: TargetEnvironment;
  acknowledgement: string;
  scopeNotes?: string;
}

export interface AddTargetInput {
  name: string;
  kind: TargetKind;
  environment: TargetEnvironment;
  baseUrl?: string;
  description?: string;
}

export interface StartSessionInput {
  targetId: string;
  kind: SessionKind;
  actor: string;
  note?: string;
}

export interface RecordEvidenceInput {
  kind: EvidenceKind;
  mediaType: string;
  content: Uint8Array | string;
  sessionId?: string;
  source?: string;
}

export interface RecordObservationInput {
  sessionId: string;
  kind: string;
  summary: string;
  evidenceRefs?: string[];
}

/**
 * ProjectStore owns one project directory: its SQLite database and its
 * content-addressed evidence store. It is the only writer to a project, it
 * enforces the authorisation rule before any target work, and it records an
 * event for every change so the history is inspectable.
 */
export class ProjectStore {
  private readonly db: DatabaseSync;
  private readonly evidence: EvidenceStore;
  readonly dir: string;
  private readonly clock: Clock;

  private constructor(dir: string, db: DatabaseSync, clock: Clock) {
    this.dir = dir;
    this.db = db;
    this.clock = clock;
    this.evidence = new EvidenceStore(join(dir, 'evidence'));
  }

  /** Create a new project directory and initialise it. */
  static create(dir: string, input: CreateProjectInput, clock: Clock = systemClock): ProjectStore {
    if (existsSync(join(dir, 'project.db'))) {
      throw new RelicError('ALREADY_EXISTS', 'A Relic project already exists here', { dir });
    }
    mkdirSync(dir, { recursive: true });
    const db = new DatabaseSync(join(dir, 'project.db'));
    db.exec(SCHEMA_DDL);

    const store = new ProjectStore(dir, db, clock);
    const now = clock.now();
    store.setMeta('store_schema_version', String(STORE_SCHEMA_VERSION));
    store.setMeta('relic_version', RELIC_VERSION);

    const project: ArchaeologyProject = archaeologyProjectSchema.parse({
      id: createId('project'),
      schemaVersion: PROJECT_SCHEMA_VERSION,
      name: input.name,
      ...(input.description !== undefined ? { description: input.description } : {}),
      relicVersion: RELIC_VERSION,
      createdAt: now,
      updatedAt: now,
    });
    store.setMeta('project_id', project.id);
    store.insert('projects', project.id, project.schemaVersion, project, {
      created_at: project.createdAt,
      updated_at: project.updatedAt,
    });
    store.emit('project.created', {
      projectId: project.id,
      actor: 'system',
      payload: { name: project.name },
    });

    const policy = defaultExplorationPolicy({
      id: createId('policy'),
      projectId: project.id,
      timestamp: now,
    });
    store.insert('policies', policy.id, policy.schemaVersion, policy, { project_id: project.id });
    store.emit('policy.configured', {
      projectId: project.id,
      actor: 'system',
      payload: { mode: policy.mode },
    });

    // Write the portable project descriptor.
    writeFileSync(
      join(dir, 'relic.json'),
      `${JSON.stringify(
        {
          format: 'relic-project',
          storeSchemaVersion: STORE_SCHEMA_VERSION,
          relicVersion: RELIC_VERSION,
          projectId: project.id,
          createdAt: now,
        },
        null,
        2,
      )}\n`,
    );

    return store;
  }

  /** Open an existing project directory. */
  static open(dir: string, clock: Clock = systemClock): ProjectStore {
    if (!existsSync(join(dir, 'project.db'))) {
      throw new RelicError('NOT_FOUND', 'No Relic project found here', { dir });
    }
    const db = new DatabaseSync(join(dir, 'project.db'));
    db.exec(SCHEMA_DDL);
    return new ProjectStore(dir, db, clock);
  }

  close(): void {
    this.db.close();
  }

  get evidenceStore(): EvidenceStore {
    return this.evidence;
  }

  // ---- meta ----

  private setMeta(key: string, value: string): void {
    this.db
      .prepare(
        'INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
      )
      .run(key, value);
  }

  private getMeta(key: string): string | undefined {
    const row = this.db.prepare('SELECT value FROM meta WHERE key = ?').get(key) as unknown as
      { value: string } | undefined;
    return row?.value;
  }

  // ---- generic persistence ----

  private insert(
    table: string,
    id: string,
    schemaVersion: number,
    record: unknown,
    extra: Record<string, string> = {},
  ): void {
    const columns = ['id', 'schema_version', 'data', ...Object.keys(extra)];
    const placeholders = columns.map(() => '?').join(', ');
    const values = [id, schemaVersion, canonicalJson(record), ...Object.values(extra)];
    this.db
      .prepare(`INSERT INTO ${table} (${columns.join(', ')}) VALUES (${placeholders})`)
      .run(...values);
  }

  private update(table: string, id: string, schemaVersion: number, record: unknown): void {
    this.db
      .prepare(`UPDATE ${table} SET schema_version = ?, data = ? WHERE id = ?`)
      .run(schemaVersion, canonicalJson(record), id);
  }

  // ---- events ----

  private emit(
    type: EventType,
    input: {
      projectId: string;
      actor: string;
      sessionId?: string;
      payload?: Record<string, unknown>;
      evidenceRefs?: string[];
    },
  ): RelicEvent {
    const event = createEvent(this.clock, { type, ...input });
    this.insert('events', event.id, event.schemaVersion, event, {
      project_id: event.projectId,
      timestamp: event.timestamp,
    });
    return event;
  }

  listEvents(): RelicEvent[] {
    const rows = this.db
      .prepare('SELECT schema_version, data FROM events ORDER BY timestamp, id')
      .all() as unknown as Row[];
    return rows.map((r) => eventSchema.parse(JSON.parse(r.data)));
  }

  // ---- project ----

  getProject(): ArchaeologyProject {
    const row = this.db
      .prepare('SELECT schema_version, data FROM projects LIMIT 1')
      .get() as unknown as Row | undefined;
    if (!row) throw new RelicError('NOT_FOUND', 'Project record missing', {});
    return archaeologyProjectSchema.parse(migrateRow('project', row));
  }

  // ---- authorisation ----

  declareAuthorisation(input: DeclareAuthorisationInput): AuthorisationDeclaration {
    const project = this.getProject();
    const now = this.clock.now();
    const declaration: AuthorisationDeclaration = authorisationDeclarationSchema.parse({
      id: createId('authorisation'),
      schemaVersion: AUTHORISATION_SCHEMA_VERSION,
      projectId: project.id,
      targetName: input.targetName,
      owner: input.owner,
      authorisedBy: input.authorisedBy,
      environment: input.environment,
      authorised: true,
      acknowledgement: input.acknowledgement,
      acknowledgedAt: now,
      ...(input.scopeNotes !== undefined ? { scopeNotes: input.scopeNotes } : {}),
      createdAt: now,
      updatedAt: now,
    });
    // One authorisation per project in Phase 1: replace any prior declaration.
    this.db.prepare('DELETE FROM authorisations WHERE project_id = ?').run(project.id);
    this.insert('authorisations', declaration.id, declaration.schemaVersion, declaration, {
      project_id: project.id,
    });
    this.emit('authorisation.declared', {
      projectId: project.id,
      actor: input.authorisedBy,
      payload: { targetName: input.targetName, environment: input.environment },
    });
    return declaration;
  }

  getAuthorisation(): AuthorisationDeclaration | undefined {
    const row = this.db
      .prepare('SELECT schema_version, data FROM authorisations LIMIT 1')
      .get() as unknown as Row | undefined;
    if (!row) return undefined;
    return authorisationDeclarationSchema.parse(JSON.parse(row.data));
  }

  // ---- policy ----

  getPolicy(): ExplorationPolicy {
    const row = this.db
      .prepare('SELECT schema_version, data FROM policies LIMIT 1')
      .get() as unknown as Row | undefined;
    if (!row) throw new RelicError('NOT_FOUND', 'Policy record missing', {});
    return explorationPolicySchema.parse(JSON.parse(row.data));
  }

  updatePolicy(policy: ExplorationPolicy): ExplorationPolicy {
    const validated = explorationPolicySchema.parse(policy);
    this.update('policies', validated.id, validated.schemaVersion, validated);
    this.emit('policy.configured', {
      projectId: validated.projectId,
      actor: 'user',
      payload: { mode: validated.mode },
    });
    return validated;
  }

  // ---- targets ----

  addTarget(input: AddTargetInput): Target {
    const project = this.getProject();
    const authorisation = this.getAuthorisation();
    if (!authorisation || !permitsTargetWork(authorisation)) {
      throw new RelicError(
        'AUTHORISATION_REQUIRED',
        'Declare authorisation before adding a target',
        { projectId: project.id },
      );
    }
    const now = this.clock.now();
    const target: Target = targetSchema.parse({
      id: createId('target'),
      schemaVersion: TARGET_SCHEMA_VERSION,
      projectId: project.id,
      name: input.name,
      kind: input.kind,
      environment: input.environment,
      ...(input.baseUrl !== undefined ? { baseUrl: input.baseUrl } : {}),
      ...(input.description !== undefined ? { description: input.description } : {}),
      createdAt: now,
      updatedAt: now,
    });
    this.insert('targets', target.id, target.schemaVersion, target, { project_id: project.id });
    this.emit('target.added', {
      projectId: project.id,
      actor: 'user',
      payload: { name: target.name, kind: target.kind, environment: target.environment },
    });
    return target;
  }

  listTargets(): Target[] {
    const rows = this.db
      .prepare('SELECT schema_version, data FROM targets ORDER BY id')
      .all() as unknown as Row[];
    return rows.map((r) => targetSchema.parse(migrateRow('target', r)));
  }

  getTarget(id: string): Target {
    const row = this.db
      .prepare('SELECT schema_version, data FROM targets WHERE id = ?')
      .get(id) as unknown as Row | undefined;
    if (!row) throw new RelicError('NOT_FOUND', 'Target not found', { id });
    return targetSchema.parse(migrateRow('target', row));
  }

  // ---- sessions ----

  startSession(input: StartSessionInput): Session {
    const project = this.getProject();
    this.getTarget(input.targetId); // ensure the target exists
    const now = this.clock.now();
    const session: Session = sessionSchema.parse({
      id: createId('session'),
      schemaVersion: SESSION_SCHEMA_VERSION,
      projectId: project.id,
      targetId: input.targetId,
      kind: input.kind,
      status: 'open',
      actor: input.actor,
      startedAt: now,
      ...(input.note !== undefined ? { note: input.note } : {}),
      createdAt: now,
      updatedAt: now,
    });
    this.insert('sessions', session.id, session.schemaVersion, session, { project_id: project.id });
    this.emit('session.started', {
      projectId: project.id,
      actor: input.actor,
      sessionId: session.id,
      payload: { kind: session.kind },
    });
    return session;
  }

  closeSession(id: string): Session {
    const existing = this.getSession(id);
    const now = this.clock.now();
    const closed: Session = sessionSchema.parse({
      ...existing,
      status: 'closed',
      closedAt: now,
      updatedAt: now,
    });
    this.update('sessions', id, closed.schemaVersion, closed);
    this.emit('session.closed', {
      projectId: closed.projectId,
      actor: closed.actor,
      sessionId: closed.id,
    });
    return closed;
  }

  getSession(id: string): Session {
    const row = this.db
      .prepare('SELECT schema_version, data FROM sessions WHERE id = ?')
      .get(id) as unknown as Row | undefined;
    if (!row) throw new RelicError('NOT_FOUND', 'Session not found', { id });
    return sessionSchema.parse(migrateRow('session', row));
  }

  listSessions(): Session[] {
    const rows = this.db
      .prepare('SELECT schema_version, data FROM sessions ORDER BY id')
      .all() as unknown as Row[];
    return rows.map((r) => sessionSchema.parse(migrateRow('session', r)));
  }

  // ---- evidence ----

  recordEvidence(input: RecordEvidenceInput): {
    evidence: EvidenceObject;
    alreadyExisted: boolean;
  } {
    const project = this.getProject();
    const policy = this.getPolicy();
    if (input.sessionId) this.getSession(input.sessionId); // ensure session exists

    const blob = this.evidence.record({
      content: input.content,
      mediaType: input.mediaType,
      redaction: { secrets: policy.redaction.secrets, personalData: policy.redaction.personalData },
    });

    const evidence: EvidenceObject = evidenceObjectSchema.parse({
      id: createId('evidence'),
      schemaVersion: EVIDENCE_SCHEMA_VERSION,
      projectId: project.id,
      ...(input.sessionId !== undefined ? { sessionId: input.sessionId } : {}),
      kind: input.kind,
      mediaType: input.mediaType,
      contentHash: blob.contentHash,
      byteLength: blob.byteLength,
      redaction: blob.redaction,
      redactionApplied: blob.redactionApplied,
      ...(input.source !== undefined ? { source: input.source } : {}),
      capturedAt: this.clock.now(),
    });
    this.insert('evidence', evidence.id, evidence.schemaVersion, evidence, {
      project_id: project.id,
      content_hash: evidence.contentHash,
    });
    this.emit('evidence.attached', {
      projectId: project.id,
      actor: 'user',
      ...(input.sessionId !== undefined ? { sessionId: input.sessionId } : {}),
      payload: { kind: evidence.kind, redactionFindings: evidence.redaction.length },
      evidenceRefs: [evidence.id],
    });
    return { evidence, alreadyExisted: blob.alreadyExisted };
  }

  listEvidence(): EvidenceObject[] {
    const rows = this.db
      .prepare('SELECT schema_version, data FROM evidence ORDER BY id')
      .all() as unknown as Row[];
    return rows.map((r) => evidenceObjectSchema.parse(migrateRow('evidence', r)));
  }

  getEvidence(id: string): EvidenceObject {
    const row = this.db
      .prepare('SELECT schema_version, data FROM evidence WHERE id = ?')
      .get(id) as unknown as Row | undefined;
    if (!row) throw new RelicError('NOT_FOUND', 'Evidence not found', { id });
    return evidenceObjectSchema.parse(migrateRow('evidence', row));
  }

  readEvidenceBytes(id: string): Uint8Array {
    return this.evidence.read(this.getEvidence(id).contentHash);
  }

  /** Verify one evidence object's blob against its stored hash. */
  verifyEvidence(id: string): { ok: boolean; contentHash: string; reason?: string } {
    const evidence = this.getEvidence(id);
    const result = this.evidence.verify(evidence.contentHash);
    if (result.ok) return { ok: true, contentHash: evidence.contentHash };
    return { ok: false, contentHash: evidence.contentHash, reason: result.error.message };
  }

  // ---- observations ----

  recordObservation(input: RecordObservationInput): Observation {
    const project = this.getProject();
    const session = this.getSession(input.sessionId);
    const now = this.clock.now();
    const observation: Observation = observationSchema.parse({
      id: createId('observation'),
      schemaVersion: OBSERVATION_SCHEMA_VERSION,
      projectId: project.id,
      sessionId: session.id,
      kind: input.kind,
      summary: input.summary,
      evidenceRefs: input.evidenceRefs ?? [],
      observedAt: now,
    });
    this.insert('observations', observation.id, observation.schemaVersion, observation, {
      project_id: project.id,
      session_id: session.id,
    });
    this.emit('observation.recorded', {
      projectId: project.id,
      actor: session.actor,
      sessionId: session.id,
      payload: { kind: observation.kind },
      evidenceRefs: observation.evidenceRefs,
    });
    return observation;
  }

  listObservations(): Observation[] {
    const rows = this.db
      .prepare('SELECT schema_version, data FROM observations ORDER BY id')
      .all() as unknown as Row[];
    return rows.map((r) => observationSchema.parse(migrateRow('observation', r)));
  }

  // ---- hypotheses (Phase 4) ----

  saveHypothesis(hypothesis: Hypothesis): Hypothesis {
    const validated = hypothesisSchema.parse(hypothesis);
    const exists = this.db
      .prepare('SELECT id FROM hypotheses WHERE id = ?')
      .get(validated.id) as unknown as { id: string } | undefined;
    if (exists) {
      this.update('hypotheses', validated.id, validated.schemaVersion, validated);
    } else {
      this.insert('hypotheses', validated.id, validated.schemaVersion, validated, {
        project_id: validated.projectId,
      });
      this.emit('hypothesis.created', {
        projectId: validated.projectId,
        actor: 'user',
        payload: { question: validated.question },
      });
    }
    return validated;
  }

  getHypothesis(id: string): Hypothesis {
    const row = this.db
      .prepare('SELECT schema_version, data FROM hypotheses WHERE id = ?')
      .get(id) as unknown as Row | undefined;
    if (!row) throw new RelicError('NOT_FOUND', 'Hypothesis not found', { id });
    return hypothesisSchema.parse(migrateRow('hypothesis', row));
  }

  listHypotheses(): Hypothesis[] {
    const rows = this.db
      .prepare('SELECT schema_version, data FROM hypotheses ORDER BY id')
      .all() as unknown as Row[];
    return rows.map((r) => hypothesisSchema.parse(migrateRow('hypothesis', r)));
  }

  // ---- experiments (Phase 4) ----

  saveExperiment(experiment: Experiment): Experiment {
    const validated = experimentSchema.parse(experiment);
    this.getHypothesis(validated.hypothesisId); // ensure the hypothesis exists
    this.insert('experiments', validated.id, validated.schemaVersion, validated, {
      project_id: validated.projectId,
      hypothesis_id: validated.hypothesisId,
    });
    this.emit('experiment.created', {
      projectId: validated.projectId,
      actor: 'user',
      payload: { question: validated.question, safety: validated.safety },
    });
    return validated;
  }

  getExperiment(id: string): Experiment {
    const row = this.db
      .prepare('SELECT schema_version, data FROM experiments WHERE id = ?')
      .get(id) as unknown as Row | undefined;
    if (!row) throw new RelicError('NOT_FOUND', 'Experiment not found', { id });
    return experimentSchema.parse(migrateRow('experiment', row));
  }

  listExperiments(): Experiment[] {
    const rows = this.db
      .prepare('SELECT schema_version, data FROM experiments ORDER BY id')
      .all() as unknown as Row[];
    return rows.map((r) => experimentSchema.parse(migrateRow('experiment', r)));
  }

  saveExperimentRun(run: ExperimentRun): ExperimentRun {
    const validated = experimentRunSchema.parse(run);
    this.insert('experiment_runs', validated.id, validated.schemaVersion, validated, {
      project_id: validated.projectId,
      experiment_id: validated.experimentId,
      ran_at: validated.ranAt,
    });
    this.emit('experiment.completed', {
      projectId: validated.projectId,
      actor: 'system',
      payload: {
        experimentId: validated.experimentId,
        differsAcrossVariations: validated.differsAcrossVariations,
      },
    });
    return validated;
  }

  listExperimentRuns(experimentId?: string): ExperimentRun[] {
    const rows = (experimentId
      ? this.db
          .prepare(
            'SELECT schema_version, data FROM experiment_runs WHERE experiment_id = ? ORDER BY ran_at, id',
          )
          .all(experimentId)
      : this.db
          .prepare('SELECT schema_version, data FROM experiment_runs ORDER BY ran_at, id')
          .all()) as unknown as Row[];
    return rows.map((r) => experimentRunSchema.parse(migrateRow('experimentRun', r)));
  }

  // ---- inferences (Phase 4) ----

  saveInference(inference: Inference): Inference {
    const validated = inferenceSchema.parse(inference);
    const exists = this.db
      .prepare('SELECT id FROM inferences WHERE id = ?')
      .get(validated.id) as unknown as { id: string } | undefined;
    if (exists) {
      this.update('inferences', validated.id, validated.schemaVersion, validated);
      this.emit(validated.humanConfirmed ? 'inference.confirmed' : 'inference.updated', {
        projectId: validated.projectId,
        actor: validated.humanConfirmed ? 'user' : 'system',
        payload: {
          claim: validated.claim,
          status: validated.status,
          level: validated.confidence.level,
        },
      });
    } else {
      this.insert('inferences', validated.id, validated.schemaVersion, validated, {
        project_id: validated.projectId,
      });
      this.emit('inference.updated', {
        projectId: validated.projectId,
        actor: 'system',
        payload: {
          claim: validated.claim,
          status: validated.status,
          level: validated.confidence.level,
        },
      });
    }
    return validated;
  }

  getInference(id: string): Inference {
    const row = this.db
      .prepare('SELECT schema_version, data FROM inferences WHERE id = ?')
      .get(id) as unknown as Row | undefined;
    if (!row) throw new RelicError('NOT_FOUND', 'Inference not found', { id });
    return inferenceSchema.parse(migrateRow('inference', row));
  }

  listInferences(): Inference[] {
    const rows = this.db
      .prepare('SELECT schema_version, data FROM inferences ORDER BY id')
      .all() as unknown as Row[];
    return rows.map((r) => inferenceSchema.parse(migrateRow('inference', r)));
  }

  // ---- semantic operations / Ghost API (Phase 6) ----

  saveOperation(operation: SemanticOperation): SemanticOperation {
    const validated = semanticOperationSchema.parse(operation);
    this.getTarget(validated.targetId); // ensure the target exists
    const exists = this.db
      .prepare('SELECT id FROM operations WHERE id = ?')
      .get(validated.id) as unknown as { id: string } | undefined;
    if (exists) {
      this.update('operations', validated.id, validated.schemaVersion, validated);
    } else {
      this.insert('operations', validated.id, validated.schemaVersion, validated, {
        project_id: validated.projectId,
        target_id: validated.targetId,
        name: validated.name,
      });
      this.emit('operation.defined', {
        projectId: validated.projectId,
        actor: 'user',
        payload: { name: validated.name, kind: validated.kind },
      });
    }
    return validated;
  }

  getOperation(id: string): SemanticOperation {
    const row = this.db
      .prepare('SELECT schema_version, data FROM operations WHERE id = ?')
      .get(id) as unknown as Row | undefined;
    if (!row) throw new RelicError('NOT_FOUND', 'Operation not found', { id });
    return semanticOperationSchema.parse(migrateRow('operation', row));
  }

  getOperationByName(name: string): SemanticOperation {
    const row = this.db
      .prepare('SELECT schema_version, data FROM operations WHERE name = ?')
      .get(name) as unknown as Row | undefined;
    if (!row) throw new RelicError('NOT_FOUND', 'Operation not found', { name });
    return semanticOperationSchema.parse(migrateRow('operation', row));
  }

  listOperations(): SemanticOperation[] {
    const rows = this.db
      .prepare('SELECT schema_version, data FROM operations ORDER BY name')
      .all() as unknown as Row[];
    return rows.map((r) => semanticOperationSchema.parse(migrateRow('operation', r)));
  }

  saveInvocation(invocation: OperationInvocation): OperationInvocation {
    const validated = operationInvocationSchema.parse(invocation);
    this.insert('invocations', validated.id, validated.schemaVersion, validated, {
      project_id: validated.projectId,
      operation_id: validated.operationId,
      ran_at: validated.ranAt,
    });
    this.emit('operation.invoked', {
      projectId: validated.projectId,
      actor: 'system',
      payload: { operationId: validated.operationId, status: validated.status },
      evidenceRefs: validated.evidenceRefs,
    });
    // A verified invocation raises the operation's verified count.
    if (validated.status === 'verified') {
      const operation = this.getOperation(validated.operationId);
      this.update('operations', operation.id, operation.schemaVersion, {
        ...operation,
        verifiedInvocations: operation.verifiedInvocations + 1,
        updatedAt: validated.ranAt,
      });
    }
    return validated;
  }

  listInvocations(operationId?: string): OperationInvocation[] {
    const rows = (operationId
      ? this.db
          .prepare(
            'SELECT schema_version, data FROM invocations WHERE operation_id = ? ORDER BY ran_at, id',
          )
          .all(operationId)
      : this.db
          .prepare('SELECT schema_version, data FROM invocations ORDER BY ran_at, id')
          .all()) as unknown as Row[];
    return rows.map((r) => operationInvocationSchema.parse(migrateRow('invocation', r)));
  }

  // ---- exploration runs (Phase 7) ----

  saveExplorationRun(run: ExplorationRun): ExplorationRun {
    const validated = explorationRunSchema.parse(run);
    this.getTarget(validated.targetId);
    this.insert('exploration_runs', validated.id, validated.schemaVersion, validated, {
      project_id: validated.projectId,
      target_id: validated.targetId,
      started_at: validated.startedAt,
    });
    this.emit('exploration.completed', {
      projectId: validated.projectId,
      actor: 'explorer',
      sessionId: validated.sessionId,
      payload: {
        pagesVisited: validated.stats.pagesVisited,
        newScreens: validated.stats.newScreens,
        actionsQueued: validated.stats.actionsQueued,
        stopReason: validated.stopReason,
      },
    });
    return validated;
  }

  getExplorationRun(id: string): ExplorationRun {
    const row = this.db
      .prepare('SELECT schema_version, data FROM exploration_runs WHERE id = ?')
      .get(id) as unknown as Row | undefined;
    if (!row) throw new RelicError('NOT_FOUND', 'Exploration run not found', { id });
    return explorationRunSchema.parse(migrateRow('explorationRun', row));
  }

  listExplorationRuns(): ExplorationRun[] {
    const rows = this.db
      .prepare('SELECT schema_version, data FROM exploration_runs ORDER BY started_at, id')
      .all() as unknown as Row[];
    return rows.map((r) => explorationRunSchema.parse(migrateRow('explorationRun', r)));
  }

  /** All still-pending queued actions across every exploration run. */
  pendingQueuedActions(): { runId: string; action: ExplorationRun['queuedActions'][number] }[] {
    return this.listExplorationRuns().flatMap((run) =>
      run.queuedActions
        .filter((a) => a.status === 'pending')
        .map((action) => ({ runId: run.id, action })),
    );
  }

  // ---- API endpoints (Phase 8) ----

  saveApiEndpoint(endpoint: ApiEndpoint): ApiEndpoint {
    const validated = apiEndpointSchema.parse(endpoint);
    this.getTarget(validated.targetId);
    const exists = this.db
      .prepare('SELECT id FROM api_endpoints WHERE id = ?')
      .get(validated.id) as unknown as { id: string } | undefined;
    if (exists) {
      this.update('api_endpoints', validated.id, validated.schemaVersion, validated);
    } else {
      this.insert('api_endpoints', validated.id, validated.schemaVersion, validated, {
        project_id: validated.projectId,
        target_id: validated.targetId,
        method: validated.method,
        path_template: validated.pathTemplate,
      });
    }
    return validated;
  }

  listApiEndpoints(): ApiEndpoint[] {
    const rows = this.db
      .prepare('SELECT schema_version, data FROM api_endpoints ORDER BY path_template, method')
      .all() as unknown as Row[];
    return rows.map((r) => apiEndpointSchema.parse(migrateRow('apiEndpoint', r)));
  }

  /** A stable content hash over the whole project, for quick integrity comparison. */
  projectContentHash(): string {
    return hashCanonical({
      project: this.getProject(),
      authorisation: this.getAuthorisation() ?? null,
      policy: this.getPolicy(),
      targets: this.listTargets(),
      sessions: this.listSessions(),
      observations: this.listObservations(),
      evidence: this.listEvidence(),
      hypotheses: this.listHypotheses(),
      experiments: this.listExperiments(),
      experimentRuns: this.listExperimentRuns(),
      inferences: this.listInferences(),
      operations: this.listOperations(),
      invocations: this.listInvocations(),
      explorationRuns: this.listExplorationRuns(),
      apiEndpoints: this.listApiEndpoints(),
      events: this.listEvents(),
    });
  }
}

/** Run the domain migration plan for a row, then hand back the migrated record. */
function migrateRow(aggregate: keyof typeof DOMAIN_MIGRATIONS, row: Row): Record<string, unknown> {
  const parsed = JSON.parse(row.data) as Record<string, unknown>;
  return migrate(DOMAIN_MIGRATIONS[aggregate], row.schema_version, parsed);
}
