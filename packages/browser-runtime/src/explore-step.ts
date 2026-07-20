import { WebCaptureRunner } from './runner.js';
import type { ProjectStore } from '@relic/storage';

/**
 * A browser-backed exploration step for the planner. It reuses the controlled
 * capture runner to record each visited page as evidence, then extracts the
 * page's links so the planner can decide where to go next. Like all capture in
 * this build, it only navigates and reads — it never acts on the page.
 */
export interface BrowserExploreStep {
  step: (
    url: string,
  ) => Promise<{ title: string; links: { url: string; label: string }[]; evidenceCount: number }>;
  sessionId: string;
  close: () => Promise<void>;
}

export async function createBrowserExploreStep(
  store: ProjectStore,
  targetId: string,
  options: { actor?: string; headed?: boolean } = {},
): Promise<BrowserExploreStep> {
  const runner = await WebCaptureRunner.start(store, {
    targetId,
    actor: options.actor ?? 'explorer',
    ...(options.headed !== undefined ? { headed: options.headed } : {}),
  });

  const step = async (url: string) => {
    const capture = await runner.capture(url);
    const links = await runner.extractLinks();
    return { title: capture.title, links, evidenceCount: capture.artifacts.length };
  };

  return {
    step,
    sessionId: runner.sessionIdentifier,
    close: () => runner.close(),
  };
}
