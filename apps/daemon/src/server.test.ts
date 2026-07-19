import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fixedClock } from '@relic/core';
import { ProjectStore } from '@relic/storage';
import { REQUIRED_ACKNOWLEDGEMENT } from '@relic/policy';
import { buildApp } from './server.js';

let dir: string;
let store: ProjectStore;
const TOKEN = 'test-token-0123456789';
let evidenceId: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'relic-daemon-'));
  store = ProjectStore.create(
    join(dir, 'p'),
    { name: 'Example CRM' },
    fixedClock('2026-07-19T12:00:00.000Z', 1000),
  );
  store.declareAuthorisation({
    targetName: 'Example CRM',
    owner: 'Acme',
    authorisedBy: 'alice',
    environment: 'staging',
    acknowledgement: REQUIRED_ACKNOWLEDGEMENT,
  });
  const target = store.addTarget({ name: 'CRM', kind: 'web-app', environment: 'staging' });
  const session = store.startSession({
    targetId: target.id,
    kind: 'manual-demonstration',
    actor: 'alice',
  });
  evidenceId = store.recordEvidence({
    kind: 'http-exchange',
    mediaType: 'application/json',
    sessionId: session.id,
    content: '{"password":"hunter2super"}',
  }).evidence.id;
});

afterEach(() => {
  store.close();
  rmSync(dir, { recursive: true, force: true });
});

function app() {
  return buildApp(store, { token: TOKEN });
}
const auth = { Authorization: `Bearer ${TOKEN}` };

describe('daemon API', () => {
  it('serves health without a token', async () => {
    const res = await app().request('/api/health');
    expect(res.status).toBe(200);
  });

  it('refuses the data API without a token', async () => {
    const res = await app().request('/api/overview');
    expect(res.status).toBe(401);
  });

  it('refuses a wrong token', async () => {
    const res = await app().request('/api/overview', {
      headers: { Authorization: 'Bearer wrong' },
    });
    expect(res.status).toBe(401);
  });

  it('returns an overview with the token', async () => {
    const res = await app().request('/api/overview', { headers: auth });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      project: { name: string };
      authorised: boolean;
      counts: { evidence: number; evidenceWithRedactions: number };
    };
    expect(body.project.name).toBe('Example CRM');
    expect(body.authorised).toBe(true);
    expect(body.counts.evidence).toBe(1);
    expect(body.counts.evidenceWithRedactions).toBe(1);
  });

  it('serves redacted evidence content as plain text', async () => {
    const res = await app().request(`/api/evidence/${evidenceId}/content`, { headers: auth });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/plain');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    const text = await res.text();
    expect(text).not.toContain('hunter2super');
  });

  it('reports integrity via /api/verify', async () => {
    const res = await app().request('/api/verify', { headers: auth });
    const body = (await res.json()) as { ok: boolean; checked: number };
    expect(body.ok).toBe(true);
    expect(body.checked).toBe(1);
  });

  it('sets a strict content-security-policy', async () => {
    const res = await app().request('/api/health');
    expect(res.headers.get('content-security-policy')).toContain("default-src 'self'");
  });
});
