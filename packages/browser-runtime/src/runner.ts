import {
  chromium,
  type Browser,
  type BrowserContext,
  type CDPSession,
  type ConsoleMessage,
  type Page,
} from 'playwright';
import { RelicError } from '@relic/core';
import { decide, type ExplorationPolicy } from '@relic/policy';
import type { EvidenceKind } from '@relic/domain';
import type { ProjectStore } from '@relic/storage';

/**
 * The controlled browser runtime. It opens an authorised target in an isolated
 * Chromium context and captures what a page presents — DOM, accessibility tree,
 * screenshot, network exchanges, console — as evidence, checking the exploration
 * policy before every navigation. It only navigates and reads; it never submits,
 * mutates, or acts on the page, so a conservative policy permits capture.
 *
 * Every captured artifact runs through the evidence store's redaction pipeline
 * before storage, so secrets in the DOM or in network headers never reach disk.
 */

interface NetworkExchange {
  method: string;
  url: string;
  status: number;
  requestHeaders: Record<string, string>;
  responseHeaders: Record<string, string>;
}

interface ConsoleRecord {
  type: string;
  text: string;
}

export interface CapturedArtifact {
  kind: EvidenceKind;
  evidenceId: string;
  redactions: number;
}

export interface CaptureResult {
  url: string;
  title: string;
  observationId: string;
  artifacts: CapturedArtifact[];
}

export interface StartOptions {
  targetId: string;
  actor: string;
  headed?: boolean;
}

export class WebCaptureRunner {
  private net: NetworkExchange[] = [];
  private consoleLog: ConsoleRecord[] = [];
  private prevUrl: string | null = null;

  private constructor(
    private readonly store: ProjectStore,
    private readonly sessionId: string,
    private readonly browser: Browser,
    private readonly context: BrowserContext,
    private readonly page: Page,
    private readonly cdp: CDPSession,
    private readonly policy: ExplorationPolicy,
    private readonly origin: string | undefined,
  ) {}

  static async start(store: ProjectStore, options: StartOptions): Promise<WebCaptureRunner> {
    const target = store.getTarget(options.targetId);
    const policy = store.getPolicy();
    const session = store.startSession({
      targetId: options.targetId,
      kind: 'manual-demonstration',
      actor: options.actor,
    });

    const browser = await chromium.launch({ headless: !options.headed });
    const context = await browser.newContext({
      acceptDownloads: policy.permissions.allowFileDownloads,
      // Isolated: no persisted storage state, no shared cookies between sessions.
    });
    const page = await context.newPage();
    const cdp = await context.newCDPSession(page);
    await cdp.send('Accessibility.enable');

    const runner = new WebCaptureRunner(
      store,
      session.id,
      browser,
      context,
      page,
      cdp,
      policy,
      target.baseUrl ? new URL(target.baseUrl).origin : undefined,
    );
    runner.attachListeners();
    return runner;
  }

  private attachListeners(): void {
    this.page.on('console', (message: ConsoleMessage) => {
      this.consoleLog.push({ type: message.type(), text: message.text() });
    });
    this.page.on('response', (response) => {
      try {
        this.net.push({
          method: response.request().method(),
          url: response.url(),
          status: response.status(),
          requestHeaders: response.request().headers(),
          responseHeaders: response.headers(),
        });
      } catch {
        // A response can be gone before we read it; skip rather than fail capture.
      }
    });
  }

  /** Fetch the full accessibility tree over the Chrome DevTools Protocol. */
  private async captureAccessibilityTree(): Promise<unknown> {
    try {
      const result = (await this.cdp.send('Accessibility.getFullAXTree')) as { nodes: unknown[] };
      return result.nodes;
    } catch {
      return null;
    }
  }

  private isExternal(url: string): boolean {
    if (!this.origin) return false;
    try {
      return new URL(url).origin !== this.origin;
    } catch {
      return false;
    }
  }

  /** Navigate to a URL under policy and capture the resulting page as evidence. */
  async capture(url: string): Promise<CaptureResult> {
    const decision = decide(this.policy, { type: 'navigate', external: this.isExternal(url) });
    if (decision.effect !== 'allow') {
      throw new RelicError(
        'POLICY_DENIED',
        `Navigation to ${url} is not permitted: ${decision.reason}`,
        {
          url,
          ruleId: decision.ruleId,
          effect: decision.effect,
        },
      );
    }

    this.net = [];
    this.consoleLog = [];
    await this.page.goto(url, { waitUntil: 'domcontentloaded', timeout: 20_000 });
    await this.page.waitForTimeout(150);

    const title = await this.page.title();
    const dom = await this.page.content();
    const accessibility = await this.captureAccessibilityTree();
    const screenshot = await this.page.screenshot({ type: 'png' });

    const artifacts: CapturedArtifact[] = [];
    const record = (
      kind: EvidenceKind,
      mediaType: string,
      content: Uint8Array | string,
    ): string => {
      const { evidence } = this.store.recordEvidence({
        kind,
        mediaType,
        content,
        sessionId: this.sessionId,
        source: url,
      });
      artifacts.push({
        kind,
        evidenceId: evidence.id,
        redactions: evidence.redaction.reduce((n, f) => n + f.count, 0),
      });
      return evidence.id;
    };

    const evidenceRefs: string[] = [];
    evidenceRefs.push(record('dom-snapshot', 'text/html', dom));
    evidenceRefs.push(
      record('accessibility-tree', 'application/json', JSON.stringify(accessibility ?? null)),
    );
    evidenceRefs.push(record('screenshot', 'image/png', new Uint8Array(screenshot)));
    if (this.net.length > 0) {
      evidenceRefs.push(record('http-exchange', 'application/json', JSON.stringify(this.net)));
    }
    if (this.consoleLog.length > 0) {
      evidenceRefs.push(record('console-log', 'application/json', JSON.stringify(this.consoleLog)));
    }

    const observation = this.store.recordObservation({
      sessionId: this.sessionId,
      kind: 'page.captured',
      summary: `${title || '(untitled)'} @ ${url}`,
      evidenceRefs,
    });

    if (this.prevUrl && this.prevUrl !== url) {
      this.store.recordObservation({
        sessionId: this.sessionId,
        kind: 'navigation',
        summary: `${this.prevUrl} -> ${url}`,
        evidenceRefs: [],
      });
    }
    this.prevUrl = url;

    return { url, title, observationId: observation.id, artifacts };
  }

  /** Capture a demonstrated navigation path, one page at a time. */
  async captureSequence(urls: string[]): Promise<CaptureResult[]> {
    const results: CaptureResult[] = [];
    for (const url of urls) {
      results.push(await this.capture(url));
    }
    return results;
  }

  get sessionIdentifier(): string {
    return this.sessionId;
  }

  /**
   * Extract the anchor links from the current page as absolute URLs with their
   * visible text. Used by the exploration planner to decide where to go next.
   * Reading only — this does not click or follow anything.
   */
  async extractLinks(): Promise<{ url: string; label: string }[]> {
    // page.$$eval is Playwright's DOM query helper (runs the static callback over
    // matched nodes in the page context) — not JavaScript eval(); no code injection.
    const raw = await this.page
      .$$eval('a[href]', (anchors) =>
        anchors.map((a) => ({
          href: (a as unknown as { href: string }).href,
          text: (a.textContent ?? '').replace(/\s+/g, ' ').trim(),
        })),
      )
      .catch(() => [] as { href: string; text: string }[]);

    const seen = new Set<string>();
    const links: { url: string; label: string }[] = [];
    for (const { href, text } of raw) {
      if (!href || href.startsWith('javascript:') || href.startsWith('mailto:')) continue;
      const normalised = href.split('#')[0] ?? href;
      if (seen.has(normalised)) continue;
      seen.add(normalised);
      links.push({ url: normalised, label: text });
    }
    return links;
  }

  async close(): Promise<void> {
    await this.context.close();
    await this.browser.close();
    this.store.closeSession(this.sessionId);
  }
}

/** True when a Chromium executable is available to launch. */
export function chromiumAvailable(): boolean {
  try {
    const path = chromium.executablePath();
    return typeof path === 'string' && path.length > 0;
  } catch {
    return false;
  }
}
