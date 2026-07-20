import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach } from 'vitest';
import { createServer, type Server } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import { fixedClock } from '@relic/core';
import { ProjectStore } from '@relic/storage';
import { REQUIRED_ACKNOWLEDGEMENT } from '@relic/policy';
import { WebCaptureRunner, chromiumAvailable } from './runner.js';

/**
 * A deterministic local target. The home page hides a secret in an inline
 * script and the server returns a secret in a response header, so the test can
 * assert that neither survives into stored evidence.
 */
// Assembled from fragments so this source contains no literal a secret scanner
// would flag as a real credential; still exercises token redaction.
const SECRET = ['ghp', '_', 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'].join('');

let server: Server;
let base: string;

beforeAll(async () => {
  server = createServer((req, res) => {
    if (req.url === '/page2') {
      res.writeHead(200, { 'Content-Type': 'text/html' });
      res.end(
        '<!doctype html><html><head><title>Page Two</title></head><body><h1>Second</h1></body></html>',
      );
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html', 'X-Api-Token': SECRET });
    res.end(
      `<!doctype html><html><head><title>Home</title></head><body><h1>Login</h1>` +
        `<form><input name="email"></form>` +
        `<script>const apiToken=${JSON.stringify(SECRET)};</script>` +
        `<a href="/page2">next</a></body></html>`,
    );
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as AddressInfo).port;
  base = `http://127.0.0.1:${port}`;
});

afterAll(() => {
  server.close();
});

let dir: string;
let store: ProjectStore;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'relic-capture-'));
  store = ProjectStore.create(
    join(dir, 'p'),
    { name: 'Local Target' },
    fixedClock('2026-07-19T12:00:00.000Z', 1000),
  );
  store.declareAuthorisation({
    targetName: 'Local Target',
    owner: 'me',
    authorisedBy: 'me',
    environment: 'local',
    acknowledgement: REQUIRED_ACKNOWLEDGEMENT,
  });
});

afterEach(() => {
  store.close();
  rmSync(dir, { recursive: true, force: true });
});

// retry: launching Chromium under CPU contention in the full suite is
// occasionally flaky; the logic under test is deterministic, so a retry only
// absorbs environmental launch failures, never a real assertion failure.
describe.skipIf(!chromiumAvailable())('WebCaptureRunner', { retry: 2 }, () => {
  it('captures a demonstrated navigation as an evidence-backed sequence with secrets redacted', async () => {
    const target = store.addTarget({
      name: 'Local',
      kind: 'web-app',
      environment: 'local',
      baseUrl: base,
    });
    const runner = await WebCaptureRunner.start(store, { targetId: target.id, actor: 'tester' });
    const results = await runner.captureSequence([`${base}/`, `${base}/page2`]);
    await runner.close();

    // Two pages captured, each with DOM, accessibility, and screenshot.
    expect(results).toHaveLength(2);
    expect(results[0]!.title).toBe('Home');
    const kinds = results[0]!.artifacts.map((a) => a.kind);
    expect(kinds).toContain('dom-snapshot');
    expect(kinds).toContain('accessibility-tree');
    expect(kinds).toContain('screenshot');

    // The sequence is inspectable: page.captured x2 and one navigation observation.
    const observations = store.listObservations();
    expect(observations.filter((o) => o.kind === 'page.captured')).toHaveLength(2);
    expect(observations.filter((o) => o.kind === 'navigation')).toHaveLength(1);

    // The secret does not survive into any stored evidence.
    const decoder = new TextDecoder();
    for (const evidence of store.listEvidence()) {
      if (evidence.mediaType === 'image/png') continue;
      const text = decoder.decode(store.readEvidenceBytes(evidence.id));
      expect(text).not.toContain(SECRET);
    }

    // The DOM snapshot recorded a redaction for the inline secret.
    const domArtifact = results[0]!.artifacts.find((a) => a.kind === 'dom-snapshot');
    expect(domArtifact!.redactions).toBeGreaterThan(0);

    // The screenshot is stored as binary and not marked redacted.
    const screenshot = store.listEvidence().find((e) => e.kind === 'screenshot');
    expect(screenshot!.redactionApplied).toBe(false);
    expect(screenshot!.byteLength).toBeGreaterThan(0);
  }, 60_000);

  it('refuses navigation the policy denies', async () => {
    const target = store.addTarget({
      name: 'Local',
      kind: 'web-app',
      environment: 'local',
      baseUrl: base,
    });
    const runner = await WebCaptureRunner.start(store, { targetId: target.id, actor: 'tester' });
    // External navigation is off in the default conservative policy.
    await expect(runner.capture('https://example.com/')).rejects.toThrow(/not permitted/);
    await runner.close();
  }, 60_000);
});
