import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fixedClock } from '@relic/core';
import { ProjectStore } from '@relic/storage';
import { REQUIRED_ACKNOWLEDGEMENT } from '@relic/policy';
import { buildBehaviourGraph, outgoing } from './graph.js';

let dir: string;
let store: ProjectStore;
let sessionId: string;

const AX_HOME = JSON.stringify([
  { role: { value: 'link' }, name: { value: 'Next' } },
  { role: { value: 'textbox' }, name: { value: 'Email' } },
  { role: { value: 'button' }, name: { value: 'Sign in' } },
]);

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'relic-graph-'));
  store = ProjectStore.create(
    join(dir, 'p'),
    { name: 'Graph' },
    fixedClock('2026-07-19T12:00:00.000Z', 1000),
  );
  store.declareAuthorisation({
    targetName: 'Graph',
    owner: 'me',
    authorisedBy: 'me',
    environment: 'local',
    acknowledgement: REQUIRED_ACKNOWLEDGEMENT,
  });
  const target = store.addTarget({
    name: 'Graph',
    kind: 'web-app',
    environment: 'local',
    baseUrl: 'http://app.test',
  });
  sessionId = store.startSession({
    targetId: target.id,
    kind: 'manual-demonstration',
    actor: 'me',
  }).id;
});

afterEach(() => {
  store.close();
  rmSync(dir, { recursive: true, force: true });
});

function capturePage(url: string, title: string, ax: string) {
  const ev = store.recordEvidence({
    kind: 'accessibility-tree',
    mediaType: 'application/json',
    content: ax,
    sessionId,
    source: url,
  }).evidence;
  return store.recordObservation({
    sessionId,
    kind: 'page.captured',
    summary: `${title} @ ${url}`,
    evidenceRefs: [ev.id],
  });
}

describe('buildBehaviourGraph', () => {
  it('derives screens, controls, and transitions with provenance', () => {
    const home = capturePage('http://app.test/login?x=1', 'Login', AX_HOME);
    capturePage('http://app.test/dashboard', 'Dashboard', JSON.stringify([]));
    store.recordObservation({
      sessionId,
      kind: 'navigation',
      summary: 'http://app.test/login?x=1 -> http://app.test/dashboard',
      evidenceRefs: [],
    });

    const graph = buildBehaviourGraph(store);

    expect(graph.screens).toHaveLength(2);
    const login = graph.screens.find((s) => s.route.endsWith('/login'))!;
    expect(login.title).toBe('Login');
    // Query params are normalised away so the same screen is one node.
    expect(login.route).toBe('http://app.test/login');

    // Controls derived from the accessibility tree.
    expect(login.actions.map((a) => a.label).sort()).toEqual(['Next', 'Sign in']);
    expect(login.fields.map((f) => f.label)).toEqual(['Email']);

    // Provenance: the screen links back to the observation that produced it.
    expect(login.observationRefs).toContain(home.id);

    // Transition edge with provenance.
    expect(graph.transitions).toHaveLength(1);
    expect(outgoing(graph, login.id)).toHaveLength(1);
    expect(graph.transitions[0]!.toRoute).toBe('http://app.test/dashboard');

    expect(graph.coverage.screens).toBe(2);
    expect(graph.coverage.transitions).toBe(1);
  });

  it('marks a screen confirmed after repeated capture and keeps first/last times', () => {
    capturePage('http://app.test/login', 'Login', AX_HOME);
    capturePage('http://app.test/login', 'Login', AX_HOME);
    const graph = buildBehaviourGraph(store);
    const login = graph.screens.find((s) => s.route.endsWith('/login'))!;
    expect(login.captureCount).toBe(2);
    expect(login.status).toBe('confirmed');
    expect(login.firstObservedAt < login.lastObservedAt).toBe(true);
    expect(graph.coverage.screensConfirmed).toBe(1);
  });

  it('is empty for a project with no captures', () => {
    expect(buildBehaviourGraph(store).screens).toHaveLength(0);
  });
});
