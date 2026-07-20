import { createHash } from 'node:crypto';
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright';
import { RelicError } from '@relic/core';
import { decide, type ExplorationPolicy } from '@relic/policy';
import type { ProjectStore } from '@relic/storage';

/**
 * A read-only differential probe for the experiment engine. It applies a
 * variation to a URL at the query-parameter level, loads the page, and returns a
 * stable signal projected from the visible text plus the captured page as
 * evidence. It never submits a form or acts on the page: the only thing it
 * changes is the URL, so a conservative policy permits it.
 *
 * The signal is a hash of the normalised visible text with the variation values
 * themselves stripped out, so the probe measures what the variation *causes*,
 * not the mere presence of the value it set.
 */

export interface BrowserProbeOptions {
  /** The URL to probe. The variation is applied to this parameter. */
  baseUrl: string;
  /** The query parameter to set to each variation value. */
  parameter: string;
  /** A CSS selector to project the signal from; defaults to the whole body. */
  signalSelector?: string;
  sessionId?: string;
  headed?: boolean;
}

export interface BrowserProbe {
  probe: (
    variation: string,
    attempt: number,
  ) => Promise<{ signal: string; evidenceRefs: string[] }>;
  close: () => Promise<void>;
}

function normaliseText(text: string, stripValues: string[]): string {
  let out = text.replace(/\s+/g, ' ').trim();
  for (const value of stripValues) {
    if (value) out = out.split(value).join('·');
  }
  return out;
}

export async function createBrowserProbe(
  store: ProjectStore,
  policy: ExplorationPolicy,
  options: BrowserProbeOptions,
  allVariations: string[],
): Promise<BrowserProbe> {
  const origin = new URL(options.baseUrl).origin;

  const browser: Browser = await chromium.launch({ headless: !options.headed });
  const context: BrowserContext = await browser.newContext({ acceptDownloads: false });
  const page: Page = await context.newPage();

  const probe = async (variation: string, attempt: number) => {
    const url = new URL(options.baseUrl);
    url.searchParams.set(options.parameter, variation);
    const target = url.toString();

    const decision = decide(policy, {
      type: 'navigate',
      external: new URL(target).origin !== origin,
    });
    if (decision.effect !== 'allow') {
      throw new RelicError('POLICY_DENIED', `Probe navigation not permitted: ${decision.reason}`, {
        url: target,
        ruleId: decision.ruleId,
      });
    }

    await page.goto(target, { waitUntil: 'domcontentloaded', timeout: 20_000 });
    await page.waitForTimeout(100);

    const selector = options.signalSelector ?? 'body';
    const text =
      (await page
        .locator(selector)
        .first()
        .innerText()
        .catch(() => '')) || '';
    const signalSource = normaliseText(text, allVariations);
    const signal = createHash('sha256').update(signalSource).digest('hex');

    // Store the captured page text as evidence only on the first attempt per
    // variation, to keep evidence proportional while preserving provenance.
    const evidenceRefs: string[] = [];
    if (attempt === 0) {
      const { evidence } = store.recordEvidence({
        kind: 'note',
        mediaType: 'text/plain',
        content: `variation=${variation}\nsignal=${signal}\n\n${text.slice(0, 4000)}`,
        ...(options.sessionId !== undefined ? { sessionId: options.sessionId } : {}),
        source: target,
      });
      evidenceRefs.push(evidence.id);
    }

    return { signal, evidenceRefs };
  };

  return {
    probe,
    close: async () => {
      await context.close();
      await browser.close();
    },
  };
}
