import type { MigrationPlan } from '@relic/core';
import { PROJECT_SCHEMA_VERSION } from './project.js';
import { TARGET_SCHEMA_VERSION, FINGERPRINT_SCHEMA_VERSION } from './target.js';
import { SESSION_SCHEMA_VERSION } from './session.js';
import { OBSERVATION_SCHEMA_VERSION } from './observation.js';
import { EVIDENCE_SCHEMA_VERSION } from './evidence.js';
import { INFERENCE_SCHEMA_VERSION } from './inference.js';
import {
  HYPOTHESIS_SCHEMA_VERSION,
  EXPERIMENT_SCHEMA_VERSION,
  EXPERIMENT_RUN_SCHEMA_VERSION,
} from './experiment.js';
import { OPERATION_SCHEMA_VERSION, INVOCATION_SCHEMA_VERSION } from './operation.js';
import { EXPLORATION_RUN_SCHEMA_VERSION } from './exploration.js';
import { API_ENDPOINT_SCHEMA_VERSION } from './api.js';

/**
 * The current schema version of each domain aggregate, and the migration plan
 * that upgrades a stored record to it. Every aggregate is at version 1 today
 * with no steps yet; the storage layer runs these plans on read, so the day a
 * shape changes, adding a step here is all it takes.
 */
export type DomainAggregate =
  | 'project'
  | 'target'
  | 'fingerprint'
  | 'session'
  | 'observation'
  | 'evidence'
  | 'hypothesis'
  | 'experiment'
  | 'experimentRun'
  | 'inference'
  | 'operation'
  | 'invocation'
  | 'explorationRun'
  | 'apiEndpoint';

export const AGGREGATE_VERSIONS: Record<DomainAggregate, number> = {
  project: PROJECT_SCHEMA_VERSION,
  target: TARGET_SCHEMA_VERSION,
  fingerprint: FINGERPRINT_SCHEMA_VERSION,
  session: SESSION_SCHEMA_VERSION,
  observation: OBSERVATION_SCHEMA_VERSION,
  evidence: EVIDENCE_SCHEMA_VERSION,
  hypothesis: HYPOTHESIS_SCHEMA_VERSION,
  experiment: EXPERIMENT_SCHEMA_VERSION,
  experimentRun: EXPERIMENT_RUN_SCHEMA_VERSION,
  inference: INFERENCE_SCHEMA_VERSION,
  operation: OPERATION_SCHEMA_VERSION,
  invocation: INVOCATION_SCHEMA_VERSION,
  explorationRun: EXPLORATION_RUN_SCHEMA_VERSION,
  apiEndpoint: API_ENDPOINT_SCHEMA_VERSION,
};

function plan(name: DomainAggregate): MigrationPlan<Record<string, unknown>> {
  return { name, currentVersion: AGGREGATE_VERSIONS[name], steps: [] };
}

export const DOMAIN_MIGRATIONS: Record<DomainAggregate, MigrationPlan<Record<string, unknown>>> = {
  project: plan('project'),
  target: plan('target'),
  fingerprint: plan('fingerprint'),
  session: plan('session'),
  observation: plan('observation'),
  evidence: plan('evidence'),
  hypothesis: plan('hypothesis'),
  experiment: plan('experiment'),
  experimentRun: plan('experimentRun'),
  inference: plan('inference'),
  operation: plan('operation'),
  invocation: plan('invocation'),
  explorationRun: plan('explorationRun'),
  apiEndpoint: plan('apiEndpoint'),
};
