import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * A full end-to-end journey through the CLI, run as a real child process so the
 * test exercises the same binary a user would. It is the executable form of the
 * Phase 1 definition of done.
 */
const ENTRY = fileURLToPath(new URL('./index.ts', import.meta.url));
let root: string;

function relic(args: string[], opts: { expectFail?: boolean } = {}): string {
  try {
    return execFileSync(process.execPath, ['--import', 'tsx', ENTRY, ...args], {
      encoding: 'utf-8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch (error) {
    if (opts.expectFail) return String((error as { stderr?: string }).stderr ?? '');
    throw error;
  }
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'relic-cli-'));
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('relic CLI — full journey', () => {
  it('walks create → authorise → target → record → export → import → verify', () => {
    const proj = resolve(root, 'proj');
    const p = ['-p', proj];

    relic([...p, 'init', '--name', 'Example CRM']);

    // Authorisation gate blocks target creation.
    const blocked = relic(
      [...p, 'target', 'add', '--name', 'CRM', '--kind', 'web-app', '--environment', 'staging'],
      {
        expectFail: true,
      },
    );
    expect(blocked).toContain('AUTHORISATION_REQUIRED');

    relic([
      ...p,
      'auth',
      'declare',
      '--target-name',
      'Example CRM',
      '--owner',
      'Acme AG',
      '--authorised-by',
      'alice',
      '--environment',
      'staging',
      '--acknowledge',
    ]);

    const targetJson = JSON.parse(
      relic([
        ...p,
        '--json',
        'target',
        'add',
        '--name',
        'CRM',
        '--kind',
        'web-app',
        '--environment',
        'staging',
      ]),
    );
    expect(targetJson.ok).toBe(true);

    const sessionJson = JSON.parse(
      relic([
        ...p,
        '--json',
        'session',
        'start',
        '--target',
        targetJson.target.id,
        '--actor',
        'alice',
      ]),
    );

    relic([
      ...p,
      'evidence',
      'record',
      '--kind',
      'http-exchange',
      '--media-type',
      'application/json',
      '--session',
      sessionJson.session.id,
      '--text',
      '{"password":"hunter2super"}',
    ]);

    // The secret must not appear in the export bundle.
    const bundlePath = resolve(root, 'bundle.json');
    relic([...p, 'export', '--out', bundlePath]);
    const bundleText = execFileSync('cat', [bundlePath], { encoding: 'utf-8' });
    expect(bundleText).not.toContain('hunter2super');

    // Import verifies integrity and reproduces the project.
    const importedDir = resolve(root, 'imported');
    const imported = relic(['import', bundlePath, '--out', importedDir]);
    expect(imported).toContain('integrity verified');

    const verify = relic(['-p', importedDir, 'verify']);
    expect(verify).toContain('1/1 evidence intact');
  }, 30_000);
});
