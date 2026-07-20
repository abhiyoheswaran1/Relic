/**
 * The local project database schema. One SQLite file holds one project. Each
 * aggregate is stored as a row with its id, a schema version, and its canonical
 * JSON, plus the few columns worth indexing. The JSON is the source of truth;
 * the columns exist for lookup and ordering.
 */
export const STORE_SCHEMA_VERSION = 1;
export const RELIC_VERSION = '0.1.0-dev';

export const SCHEMA_DDL = `
CREATE TABLE IF NOT EXISTS meta (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS projects (
  id             TEXT PRIMARY KEY,
  schema_version INTEGER NOT NULL,
  data           TEXT NOT NULL,
  created_at     TEXT NOT NULL,
  updated_at     TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS targets (
  id             TEXT PRIMARY KEY,
  project_id     TEXT NOT NULL,
  schema_version INTEGER NOT NULL,
  data           TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS fingerprints (
  id             TEXT PRIMARY KEY,
  target_id      TEXT NOT NULL,
  schema_version INTEGER NOT NULL,
  data           TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS authorisations (
  id             TEXT PRIMARY KEY,
  project_id     TEXT NOT NULL,
  schema_version INTEGER NOT NULL,
  data           TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS policies (
  id             TEXT PRIMARY KEY,
  project_id     TEXT NOT NULL,
  schema_version INTEGER NOT NULL,
  data           TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  id             TEXT PRIMARY KEY,
  project_id     TEXT NOT NULL,
  schema_version INTEGER NOT NULL,
  data           TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS observations (
  id             TEXT PRIMARY KEY,
  project_id     TEXT NOT NULL,
  session_id     TEXT NOT NULL,
  schema_version INTEGER NOT NULL,
  data           TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS evidence (
  id             TEXT PRIMARY KEY,
  project_id     TEXT NOT NULL,
  content_hash   TEXT NOT NULL,
  schema_version INTEGER NOT NULL,
  data           TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS events (
  id             TEXT PRIMARY KEY,
  project_id     TEXT NOT NULL,
  schema_version INTEGER NOT NULL,
  timestamp      TEXT NOT NULL,
  data           TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS hypotheses (
  id             TEXT PRIMARY KEY,
  project_id     TEXT NOT NULL,
  schema_version INTEGER NOT NULL,
  data           TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS experiments (
  id             TEXT PRIMARY KEY,
  project_id     TEXT NOT NULL,
  hypothesis_id  TEXT NOT NULL,
  schema_version INTEGER NOT NULL,
  data           TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS experiment_runs (
  id             TEXT PRIMARY KEY,
  project_id     TEXT NOT NULL,
  experiment_id  TEXT NOT NULL,
  schema_version INTEGER NOT NULL,
  ran_at         TEXT NOT NULL,
  data           TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS inferences (
  id             TEXT PRIMARY KEY,
  project_id     TEXT NOT NULL,
  schema_version INTEGER NOT NULL,
  data           TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS operations (
  id             TEXT PRIMARY KEY,
  project_id     TEXT NOT NULL,
  target_id      TEXT NOT NULL,
  name           TEXT NOT NULL,
  schema_version INTEGER NOT NULL,
  data           TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS invocations (
  id             TEXT PRIMARY KEY,
  project_id     TEXT NOT NULL,
  operation_id   TEXT NOT NULL,
  schema_version INTEGER NOT NULL,
  ran_at         TEXT NOT NULL,
  data           TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS exploration_runs (
  id             TEXT PRIMARY KEY,
  project_id     TEXT NOT NULL,
  target_id      TEXT NOT NULL,
  schema_version INTEGER NOT NULL,
  started_at     TEXT NOT NULL,
  data           TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS api_endpoints (
  id             TEXT PRIMARY KEY,
  project_id     TEXT NOT NULL,
  target_id      TEXT NOT NULL,
  method         TEXT NOT NULL,
  path_template  TEXT NOT NULL,
  schema_version INTEGER NOT NULL,
  data           TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS evidence_hash ON evidence(content_hash);
CREATE INDEX IF NOT EXISTS events_order ON events(timestamp, id);
CREATE INDEX IF NOT EXISTS experiments_hypothesis ON experiments(hypothesis_id);
CREATE INDEX IF NOT EXISTS runs_experiment ON experiment_runs(experiment_id);
CREATE UNIQUE INDEX IF NOT EXISTS operations_name ON operations(name);
CREATE INDEX IF NOT EXISTS invocations_operation ON invocations(operation_id);
CREATE UNIQUE INDEX IF NOT EXISTS api_endpoint_key ON api_endpoints(target_id, method, path_template);
`;
