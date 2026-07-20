import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fixedClock } from '@relic/core';
import { ProjectStore } from '@relic/storage';
import { REQUIRED_ACKNOWLEDGEMENT } from '@relic/policy';
import type { Target } from '@relic/domain';
import { explore, type ExploreStep } from './planner.js';
import { classifyLink } from './classify.js';

let dir: string;
let store: ProjectStore;
let target: Target;
let sessionId: string;
const clock = fixedClock('2026-07-20T12:00:00.000Z', 1000);
const BASE = 'http://app.test';

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'relic-explore-'));
  store = ProjectStore.create(join(dir, 'p'), { name: 'Explore' }, clock);
  store.declareAuthorisation({
    targetName: 'App',
    owner: 'me',
    authorisedBy: 'me',
    environment: 'local',
    acknowledgement: REQUIRED_ACKNOWLEDGEMENT,
  });
  target = store.addTarget({ name: 'App', kind: 'web-app', environment: 'local', baseUrl: BASE });
  sessionId = store.startSession({
    targetId: target.id,
    kind: 'exploration',
    actor: 'explorer',
  }).id;
});

afterEach(() => {
  store.close();
  rmSync(dir, { recursive: true, force: true });
});

/** A fake site: a small link graph the injected step serves. */
const SITE: Record<string, { url: string; label: string }[]> = {
  '/': [
    { url: `${BASE}/dashboard`, label: 'Dashboard' },
    { url: `${BASE}/settings`, label: 'Settings' },
    { url: `${BASE}/account/delete`, label: 'Delete account' },
    { url: 'https://external.test/ad', label: 'Sponsor' },
  ],
  '/dashboard': [
    { url: `${BASE}/`, label: 'Home' },
    { url: `${BASE}/reports`, label: 'Reports' },
  ],
  '/settings': [{ url: `${BASE}/`, label: 'Home' }],
  '/reports': [{ url: `${BASE}/dashboard`, label: 'Back' }],
};

function makeStep(): ExploreStep {
  return async (url: string) => {
    const path = new URL(url).pathname;
    return { title: `Page ${path}`, links: SITE[path] ?? [], evidenceCount: 1 };
  };
}

describe('classifyLink', () => {
  const policy = () => store.getPolicy();
  it('follows a plain same-origin link', () => {
    expect(classifyLink(policy(), BASE, { url: `${BASE}/reports`, label: 'Reports' }).effect).toBe(
      'follow',
    );
  });
  it('queues a sensitive link for approval', () => {
    const c = classifyLink(policy(), BASE, {
      url: `${BASE}/account/delete`,
      label: 'Delete account',
    });
    expect(c.effect).toBe('queue');
    if (c.effect === 'queue') expect(c.category).toBe('delete');
  });
  it('marks a cross-origin link external', () => {
    expect(classifyLink(policy(), BASE, { url: 'https://evil.test/x', label: 'x' }).effect).toBe(
      'external',
    );
  });
});

describe('explore', () => {
  it('walks the reachable same-origin graph, dedupes, and never follows sensitive links', async () => {
    const run = await explore(store, target, {
      seedUrls: [`${BASE}/`],
      step: makeStep(),
      sessionId,
      clock,
    });

    // Visited the four reachable safe routes once each (loop prevention).
    expect(run.visitedRoutes.sort()).toEqual([
      `${BASE}/`,
      `${BASE}/dashboard`,
      `${BASE}/reports`,
      `${BASE}/settings`,
    ]);
    // The delete link was deferred, not followed.
    expect(run.queuedActions.map((q) => q.category)).toContain('delete');
    expect(run.visitedRoutes).not.toContain(`${BASE}/account/delete`);
    // The external link was skipped.
    expect(run.stats.externalSkipped).toBeGreaterThan(0);
    expect(run.stats.pagesVisited).toBe(4);
  });

  it('respects the action budget', async () => {
    const policy = store.getPolicy();
    store.updatePolicy({
      ...policy,
      limits: { ...policy.limits, maxActions: 2 },
      updatedAt: clock.now(),
    });

    const run = await explore(store, target, {
      seedUrls: [`${BASE}/`],
      step: makeStep(),
      sessionId,
      clock,
    });
    expect(run.stats.pagesVisited).toBe(2);
    expect(run.stopReason).toBe('action-budget-reached');
  });

  it('respects max depth', async () => {
    const policy = store.getPolicy();
    store.updatePolicy({
      ...policy,
      limits: { ...policy.limits, maxDepth: 1 },
      updatedAt: clock.now(),
    });

    const run = await explore(store, target, {
      seedUrls: [`${BASE}/`],
      step: makeStep(),
      sessionId,
      clock,
    });
    // Depth 0: home. Depth 1: dashboard, settings. /reports is depth 2 — not visited.
    expect(run.visitedRoutes).toContain(`${BASE}/dashboard`);
    expect(run.visitedRoutes).not.toContain(`${BASE}/reports`);
  });

  it('persists the run and exposes pending queued actions', async () => {
    const run = await explore(store, target, {
      seedUrls: [`${BASE}/`],
      step: makeStep(),
      sessionId,
      clock,
    });
    expect(store.getExplorationRun(run.id).id).toBe(run.id);
    const pending = store.pendingQueuedActions();
    expect(pending.some((p) => p.action.category === 'delete')).toBe(true);
  });
});
