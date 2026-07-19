#!/usr/bin/env node
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { resolve, dirname, join, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { serve } from '@hono/node-server';
import { ProjectStore } from '@relic/storage';
import { buildApp } from './server.js';

const CONTENT_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

/**
 * Start the local daemon. It binds to loopback only and prints a URL that
 * carries the session token in the fragment, so the console can pick it up
 * without the token ever reaching the server logs as a query string.
 */
interface Args {
  project: string;
  port: number;
  token: string;
  consoleDir: string;
}

function parseArgs(argv: string[]): Args {
  const map = new Map<string, string>();
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg?.startsWith('--')) {
      const key = arg.slice(2);
      const value = argv[i + 1]?.startsWith('--') ? 'true' : (argv[i + 1] ?? 'true');
      map.set(key, value);
    }
  }
  const here = dirname(fileURLToPath(import.meta.url));
  return {
    project: resolve(map.get('project') ?? '.'),
    port: Number(map.get('port') ?? 4319),
    token: map.get('token') ?? randomUUID(),
    consoleDir: resolve(map.get('console-dir') ?? join(here, '..', '..', 'console', 'dist')),
  };
}

function main(): void {
  const args = parseArgs(process.argv.slice(2));
  if (!existsSync(join(args.project, 'project.db'))) {
    process.stderr.write(`No Relic project at ${args.project}. Run "relic init" first.\n`);
    process.exit(1);
  }

  const store = ProjectStore.open(args.project);
  const app = buildApp(store, { token: args.token, consoleDir: args.consoleDir });

  // Serve the built console as a single-page app. Registered after /api routes,
  // so the API always wins. Path traversal outside the console dir is refused.
  if (existsSync(args.consoleDir)) {
    const consoleDir = args.consoleDir;
    app.get('/*', (c) => {
      const requested = c.req.path === '/' ? '/index.html' : c.req.path;
      const candidate = resolve(consoleDir, `.${requested}`);
      const target =
        candidate.startsWith(consoleDir) && existsSync(candidate) && statSync(candidate).isFile()
          ? candidate
          : join(consoleDir, 'index.html');
      const body = readFileSync(target);
      c.header('Content-Type', CONTENT_TYPES[extname(target)] ?? 'application/octet-stream');
      return c.body(body as unknown as ArrayBuffer);
    });
  }

  serve({ fetch: app.fetch, hostname: '127.0.0.1', port: args.port }, (info) => {
    const url = `http://127.0.0.1:${info.port}/#token=${args.token}`;
    process.stdout.write(`Relic console: ${url}\n`);
    process.stdout.write(`Project: ${store.getProject().name}\n`);
    process.stdout.write(`API token: ${args.token}\n`);
    process.stdout.write('Bound to loopback (127.0.0.1) only. Press Ctrl-C to stop.\n');
  });
}

main();
