import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach } from 'vitest';
import { createServer, type Server } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import { fixedClock, isRelicError } from '@relic/core';
import { ProjectStore } from '@relic/storage';
import { REQUIRED_ACKNOWLEDGEMENT } from '@relic/policy';
import type { Target } from '@relic/domain';
import { probe } from './prober.js';
import { recordProbe, templatizePath } from './endpoint-model.js';
import { generateOpenApi } from './openapi.js';

/** A tiny JSON API: a list endpoint, an item endpoint, and a secret in a header. */
let server: Server;
let base: string;

beforeAll(async () => {
  server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://x');
    res.setHeader('X-RateLimit-Remaining', '99');
    if (url.pathname === '/users') {
      res.writeHead(200, { 'Content-Type': 'application/json', Link: '<next>' });
      res.end(JSON.stringify({ items: [{ id: 1, name: 'Ada' }], next: '/users?page=2' }));
      return;
    }
    if (/^\/users\/\d+$/.test(url.pathname)) {
      res.writeHead(200, {
        'Content-Type': 'application/json',
        'Set-Cookie': 'sid=SECRETVALUE123',
      });
      res.end(JSON.stringify({ id: Number(url.pathname.split('/')[2]), name: 'Ada', email: null }));
      return;
    }
    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'not found' }));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(() => server.close());

let dir: string;
let store: ProjectStore;
let target: Target;
const clock = fixedClock('2026-07-20T12:00:00.000Z', 1000);

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'relic-api-'));
  store = ProjectStore.create(join(dir, 'p'), { name: 'API' }, clock);
  store.declareAuthorisation({
    targetName: 'API',
    owner: 'me',
    authorisedBy: 'me',
    environment: 'local',
    acknowledgement: REQUIRED_ACKNOWLEDGEMENT,
  });
  target = store.addTarget({ name: 'API', kind: 'http-api', environment: 'local', baseUrl: base });
});

afterEach(() => {
  store.close();
  rmSync(dir, { recursive: true, force: true });
});

describe('templatizePath', () => {
  it('replaces numeric and uuid segments with {id}', () => {
    expect(templatizePath('/users/42')).toBe('/users/{id}');
    expect(templatizePath('/orders/550e8400-e29b-41d4-a716-446655440000/items')).toBe(
      '/orders/{id}/items',
    );
    expect(templatizePath('/users')).toBe('/users');
  });
});

describe('probe (read-only)', () => {
  it('refuses a mutating method before making any request', async () => {
    await expect(
      probe(store, base, '/users', { method: 'POST' as unknown as 'GET' }),
    ).rejects.toSatisfy((e: unknown) => isRelicError(e) && e.code === 'POLICY_DENIED');
  });

  it('captures a response, infers pagination and rate-limit signals, and redacts secrets', async () => {
    const result = await probe(store, base, '/users');
    expect(result.status).toBe(200);
    expect(result.paginationSignal).toBe(true); // Link header + next key
    expect(result.rateLimitSignal).toBe(true); // X-RateLimit-Remaining

    // The Set-Cookie secret must not survive into stored evidence.
    const item = await probe(store, base, '/users/1');
    const bytes = store.readEvidenceBytes(item.evidenceId);
    expect(new TextDecoder().decode(bytes)).not.toContain('SECRETVALUE123');
  });
});

describe('endpoint model + OpenAPI', () => {
  it('reconstructs endpoints, merges path ids, and generates a candidate OpenAPI', async () => {
    await recordProbe(store, target.id, await probe(store, base, '/users'), clock);
    await recordProbe(store, target.id, await probe(store, base, '/users/1'), clock);
    await recordProbe(store, target.id, await probe(store, base, '/users/2'), clock);

    const endpoints = store.listApiEndpoints();
    // /users/1 and /users/2 collapse to one endpoint.
    const paths = endpoints.map((e) => e.pathTemplate).sort();
    expect(paths).toEqual(['/users', '/users/{id}']);

    const item = endpoints.find((e) => e.pathTemplate === '/users/{id}')!;
    expect(item.observationCount).toBe(2);
    // email was null once -> nullable string in the merged schema.
    const schema = item.responses[0]!.schema!;
    expect(schema.properties?.email?.nullable).toBe(true);

    const doc = generateOpenApi(store, target.id);
    expect(doc.openapi).toBe('3.1.0');
    expect(Object.keys(doc.paths).sort()).toEqual(['/users', '/users/{id}']);
    expect(doc.paths['/users/{id}']!.get).toBeDefined();
    // The {id} path param is declared.
    const params = (doc.paths['/users/{id}']!.get as { parameters: { name: string; in: string }[] })
      .parameters;
    expect(params.some((p) => p.name === 'id' && p.in === 'path')).toBe(true);
  });
});
