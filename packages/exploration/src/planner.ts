import { createId, systemClock, RelicError, type Clock } from '@relic/core';
import {
  type ExplorationRun,
  type QueuedAction,
  type ExplorationStopReason,
  type Target,
  EXPLORATION_RUN_SCHEMA_VERSION,
} from '@relic/domain';
import { decide, type ExplorationPolicy } from '@relic/policy';
import type { ProjectStore } from '@relic/storage';
import { classifyLink } from './classify.js';

/**
 * The exploration planner. Starting from seed URLs, it visits same-origin pages
 * within the policy's budget — a bounded breadth-first walk that captures each
 * screen it has not seen before, prevents loops by tracking visited routes, and
 * stops early when it stops finding anything new. It never follows a link that
 * looks sensitive: those are placed in an approval queue for a human. The whole
 * run is recorded, so exactly what was covered and what was deferred is
 * accountable after the fact.
 *
 * The page fetch is injected as an `ExploreStep`, so the planning logic — budget,
 * loop prevention, novelty, classification — is deterministic and testable
 * without a browser; a browser-backed step drives it against a live target.
 */

export interface ExploreStepResult {
  title: string;
  /** Absolute URLs discovered on the page, with their link text. */
  links: { url: string; label: string }[];
  /** Number of evidence objects captured for this page. */
  evidenceCount: number;
}

export type ExploreStep = (url: string, depth: number) => Promise<ExploreStepResult>;

export interface ExploreOptions {
  seedUrls: string[];
  step: ExploreStep;
  sessionId: string;
  clock?: Clock;
  /** Stop after this many consecutive visits that reveal no new route. */
  dryStreakLimit?: number;
}

function routeOf(url: string): string {
  try {
    const u = new URL(url);
    return `${u.origin}${u.pathname}`;
  } catch {
    return url;
  }
}

export async function explore(
  store: ProjectStore,
  target: Target,
  options: ExploreOptions,
): Promise<ExplorationRun> {
  if (!target.baseUrl) {
    throw new RelicError('VALIDATION_FAILED', 'Exploration target has no base URL', {
      target: target.id,
    });
  }
  const origin = new URL(target.baseUrl).origin;
  const policy: ExplorationPolicy = store.getPolicy();
  const clock = options.clock ?? systemClock;
  const dryStreakLimit = options.dryStreakLimit ?? 4;

  const startedAt = clock.now();
  const visited = new Set<string>();
  const enqueued = new Set<string>();
  const visitedRoutes: string[] = [];
  const queuedActions: QueuedAction[] = [];
  let linksSeen = 0;
  let externalSkipped = 0;
  let requestsThisRun = 0;
  let dryStreak = 0;

  interface FrontierItem {
    url: string;
    depth: number;
  }
  const frontier: FrontierItem[] = [];
  for (const seed of options.seedUrls) {
    const route = routeOf(seed);
    if (!enqueued.has(route)) {
      enqueued.add(route);
      frontier.push({ url: seed, depth: 0 });
    }
  }

  let stopReason: ExplorationStopReason = 'frontier-exhausted';

  while (frontier.length > 0) {
    if (visited.size >= policy.limits.maxActions) {
      stopReason = 'action-budget-reached';
      break;
    }
    if (requestsThisRun >= policy.limits.maxRequestsPerMinute) {
      stopReason = 'rate-limit-reached';
      break;
    }

    const item = frontier.shift()!;
    const route = routeOf(item.url);
    if (visited.has(route)) continue;

    // Policy gate before every navigation.
    const decision = decide(
      policy,
      { type: 'navigate', external: new URL(item.url).origin !== origin },
      { depth: item.depth, actionsSoFar: visited.size, requestsInLastMinute: requestsThisRun },
    );
    if (decision.effect !== 'allow') {
      if (decision.ruleId === 'limits.depth') continue; // too deep; skip this branch
      if (decision.ruleId === 'limits.actions') {
        stopReason = 'action-budget-reached';
        break;
      }
      if (decision.ruleId === 'limits.rate') {
        stopReason = 'rate-limit-reached';
        break;
      }
      continue; // any other denial: skip this link
    }

    const result = await options.step(item.url, item.depth);
    requestsThisRun += 1;
    visited.add(route);
    visitedRoutes.push(route);
    dryStreak = 0; // visiting a new route resets the streak

    for (const link of result.links) {
      linksSeen += 1;
      const linkRoute = routeOf(link.url);
      const klass = classifyLink(policy, origin, link);
      if (klass.effect === 'external') {
        externalSkipped += 1;
        continue;
      }
      if (klass.effect === 'queue') {
        // Deferred to a human — recorded, never followed.
        if (!queuedActions.some((q) => routeOf(q.url) === linkRoute)) {
          queuedActions.push({
            id: createId('queuedAction'),
            url: link.url,
            label: link.label.slice(0, 500),
            reason: klass.reason,
            category: klass.category,
            foundOnUrl: item.url,
            status: 'pending',
          });
        }
        continue;
      }
      // follow: enqueue if unseen and within depth
      if (
        !visited.has(linkRoute) &&
        !enqueued.has(linkRoute) &&
        item.depth + 1 <= policy.limits.maxDepth
      ) {
        enqueued.add(linkRoute);
        frontier.push({ url: link.url, depth: item.depth + 1 });
      }
    }

    // Coverage-guided stop: if the queued frontier has nothing genuinely new for
    // several rounds, stop rather than churn.
    const frontierHasNovel = frontier.some((f) => !visited.has(routeOf(f.url)));
    if (!frontierHasNovel) {
      dryStreak += 1;
      if (dryStreak >= dryStreakLimit) {
        stopReason = 'no-new-screens';
        break;
      }
    }
  }

  const before = countScreens(store);
  const run: ExplorationRun = store.saveExplorationRun({
    id: createId('explorationRun'),
    schemaVersion: EXPLORATION_RUN_SCHEMA_VERSION,
    projectId: store.getProject().id,
    targetId: target.id,
    sessionId: options.sessionId,
    seedUrls: options.seedUrls,
    startedAt,
    finishedAt: clock.now(),
    stopReason,
    stats: {
      pagesVisited: visited.size,
      // New screens are counted from the behaviour graph, which the captures fed.
      newScreens: before,
      linksSeen,
      externalSkipped,
      actionsQueued: queuedActions.length,
    },
    visitedRoutes,
    queuedActions,
  });
  return run;
}

/** Distinct captured routes, a proxy for screens discovered. */
function countScreens(store: ProjectStore): number {
  const routes = new Set<string>();
  for (const obs of store.listObservations()) {
    if (obs.kind === 'page.captured') {
      const match = / @ (.+)$/.exec(obs.summary);
      if (match) routes.add(routeOf(match[1]!));
    }
  }
  return routes.size;
}
