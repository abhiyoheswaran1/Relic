import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fixedClock, isRelicError } from '@relic/core';
import { REQUIRED_ACKNOWLEDGEMENT } from '@relic/policy';
import { ProjectStore } from './project-store.js';
import { exportProject } from './export.js';
import { importProject } from './import.js';

let root: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'relic-store-'));
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

function newStore(sub = 'project') {
  return ProjectStore.create(
    join(root, sub),
    { name: 'Example CRM', description: 'A staging CRM under authorised analysis' },
    fixedClock('2026-07-19T12:00:00.000Z', 1000),
  );
}

function authorise(store: ProjectStore) {
  return store.declareAuthorisation({
    targetName: 'Example CRM',
    owner: 'Acme AG',
    authorisedBy: 'alice@acme.example',
    environment: 'staging',
    acknowledgement: REQUIRED_ACKNOWLEDGEMENT,
  });
}

describe('ProjectStore — authorisation gate', () => {
  it('refuses to add a target before authorisation is declared', () => {
    const store = newStore();
    try {
      store.addTarget({ name: 'CRM', kind: 'web-app', environment: 'staging' });
      expect.unreachable();
    } catch (error) {
      expect(isRelicError(error) && error.code).toBe('AUTHORISATION_REQUIRED');
    }
    store.close();
  });

  it('allows a target once authorisation permits it', () => {
    const store = newStore();
    authorise(store);
    const target = store.addTarget({
      name: 'CRM',
      kind: 'web-app',
      environment: 'staging',
      baseUrl: 'https://crm.staging.example',
    });
    expect(target.kind).toBe('web-app');
    expect(store.listTargets()).toHaveLength(1);
    store.close();
  });
});

describe('ProjectStore — evidence and redaction', () => {
  it('records evidence with the secret redacted and integrity verifiable', () => {
    const store = newStore();
    authorise(store);
    const target = store.addTarget({ name: 'CRM', kind: 'web-app', environment: 'staging' });
    const session = store.startSession({
      targetId: target.id,
      kind: 'manual-demonstration',
      actor: 'alice',
    });

    const { evidence } = store.recordEvidence({
      kind: 'http-exchange',
      mediaType: 'application/json',
      sessionId: session.id,
      source: 'POST /login',
      content: '{"user":"alice","password":"hunter2super"}',
    });

    expect(evidence.redactionApplied).toBe(true);
    expect(evidence.redaction.some((f) => f.ruleId === 'password-field')).toBe(true);

    const bytes = store.readEvidenceBytes(evidence.id);
    expect(new TextDecoder().decode(bytes)).not.toContain('hunter2super');
    expect(store.verifyEvidence(evidence.id).ok).toBe(true);
    store.close();
  });

  it('records an event for every meaningful change', () => {
    const store = newStore();
    authorise(store);
    const target = store.addTarget({ name: 'CRM', kind: 'web-app', environment: 'staging' });
    const session = store.startSession({
      targetId: target.id,
      kind: 'manual-demonstration',
      actor: 'alice',
    });
    store.recordEvidence({
      kind: 'note',
      mediaType: 'text/plain',
      sessionId: session.id,
      content: 'observed the checkout',
    });

    const types = store.listEvents().map((e) => e.type);
    expect(types).toContain('project.created');
    expect(types).toContain('policy.configured');
    expect(types).toContain('authorisation.declared');
    expect(types).toContain('target.added');
    expect(types).toContain('session.started');
    expect(types).toContain('evidence.attached');
    store.close();
  });
});

describe('ProjectStore — export/import round-trip', () => {
  function buildPopulatedStore() {
    const store = newStore('original');
    authorise(store);
    const target = store.addTarget({ name: 'CRM', kind: 'web-app', environment: 'staging' });
    const session = store.startSession({
      targetId: target.id,
      kind: 'manual-demonstration',
      actor: 'alice',
    });
    const { evidence } = store.recordEvidence({
      kind: 'dom-snapshot',
      mediaType: 'text/html',
      sessionId: session.id,
      content: '<form><input name="email" value="alice@example.com"></form>',
    });
    store.recordObservation({
      sessionId: session.id,
      kind: 'page.loaded',
      summary: 'Login form present',
      evidenceRefs: [evidence.id],
    });
    store.closeSession(session.id);
    return store;
  }

  it('exports, imports, and re-exports to identical bytes', () => {
    const store = buildPopulatedStore();
    const first = exportProject(store);
    store.close();

    const imported = importProject(first, join(root, 'imported'));
    const second = exportProject(imported);
    imported.close();

    expect(second).toEqual(first);
    expect(second.manifestHash).toBe(first.manifestHash);
  });

  it('preserves redaction: exported evidence carries no personal data in the clear', () => {
    const store = buildPopulatedStore();
    const bundle = exportProject(store);
    store.close();
    const blobText = bundle.blobs
      .map((b) => Buffer.from(b.base64, 'base64').toString('utf-8'))
      .join('\n');
    expect(blobText).not.toContain('alice@example.com');
    expect(blobText).toContain('@example.com'); // masked, domain retained
  });

  it('rejects a bundle whose blob was tampered with', () => {
    const store = buildPopulatedStore();
    const bundle = exportProject(store);
    store.close();
    const tampered = structuredClone(bundle);
    tampered.blobs[0]!.base64 = Buffer.from('different bytes').toString('base64');
    try {
      importProject(tampered, join(root, 'bad'));
      expect.unreachable();
    } catch (error) {
      expect(isRelicError(error) && error.code).toBe('IMPORT_REJECTED');
    }
  });

  it('rejects a bundle whose manifest hash was altered', () => {
    const store = buildPopulatedStore();
    const bundle = exportProject(store);
    store.close();
    const tampered = { ...bundle, manifestHash: 'f'.repeat(64) };
    expect(() => importProject(tampered, join(root, 'bad2'))).toThrow();
  });
});

describe('ProjectStore — policy', () => {
  it('starts with a conservative policy and records updates', () => {
    const store = newStore();
    const policy = store.getPolicy();
    expect(policy.mode).toBe('conservative');
    expect(policy.permissions.allowMutations).toBe(false);

    const updated = store.updatePolicy({
      ...policy,
      mode: 'standard',
      updatedAt: '2026-07-20T00:00:00.000Z',
    });
    expect(updated.mode).toBe('standard');
    expect(store.getPolicy().mode).toBe('standard');
    store.close();
  });
});
