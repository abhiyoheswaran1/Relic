import { chromium, type Browser, type BrowserContext, type Page } from 'playwright';
import type { ProjectStore } from '@relic/storage';

/**
 * A browser-backed page reader for the Ghost API. It opens a URL in an isolated
 * Chromium context, reads the text of each declared output field's selector, and
 * records the page as evidence so every operation call is backed by observation.
 * It only navigates and reads — it never submits or acts on the page.
 */
export interface FieldSpec {
  name: string;
  selector: string;
  required: boolean;
}

export interface BrowserFieldReader {
  read: (
    url: string,
    fields: FieldSpec[],
  ) => Promise<{ fields: Record<string, string>; evidenceRefs?: string[] }>;
  close: () => Promise<void>;
}

export async function createBrowserFieldReader(
  store: ProjectStore,
  options: { sessionId?: string; headed?: boolean } = {},
): Promise<BrowserFieldReader> {
  const browser: Browser = await chromium.launch({ headless: !options.headed });
  const context: BrowserContext = await browser.newContext({ acceptDownloads: false });
  const page: Page = await context.newPage();

  const read = async (url: string, fields: FieldSpec[]) => {
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 20_000 });
    await page.waitForTimeout(100);

    const values: Record<string, string> = {};
    for (const field of fields) {
      const text = await page
        .locator(field.selector)
        .first()
        .innerText()
        .catch(() => '');
      if (text && text.trim() !== '') values[field.name] = text.trim();
    }

    const html = await page.content();
    const { evidence } = store.recordEvidence({
      kind: 'dom-snapshot',
      mediaType: 'text/html',
      content: html,
      ...(options.sessionId !== undefined ? { sessionId: options.sessionId } : {}),
      source: url,
    });

    return { fields: values, evidenceRefs: [evidence.id] };
  };

  return {
    read,
    close: async () => {
      await context.close();
      await browser.close();
    },
  };
}
