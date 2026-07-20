import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fixedClock, isRelicError } from '@relic/core';
import { ProjectStore } from '@relic/storage';
import { REQUIRED_ACKNOWLEDGEMENT } from '@relic/policy';
import { GhostClient } from './client.js';
import { buildOperationUrl } from './url.js';
import type { PageReader } from './executor.js';

let dir: string;
let store: ProjectStore;
let targetId: string;
const clock = fixedClock('2026-07-20T12:00:00.000Z', 1000);

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'relic-ghost-'));
  store = ProjectStore.create(join(dir, 'p'), { name: 'CRM' }, clock);
  store.declareAuthorisation({
    targetName: 'CRM',
    owner: 'me',
    authorisedBy: 'me',
    environment: 'local',
    acknowledgement: REQUIRED_ACKNOWLEDGEMENT,
  });
  targetId = store.addTarget({
    name: 'CRM',
    kind: 'web-app',
    environment: 'local',
    baseUrl: 'http://crm.test',
  }).id;
});

afterEach(() => {
  store.close();
  rmSync(dir, { recursive: true, force: true });
});

function defineDelivery(client: GhostClient) {
  return client.define({
    targetId,
    name: 'delivery.options',
    description: 'Delivery options for a postal code',
    urlTemplate: '/checkout',
    input: [{ name: 'postal', in: 'query', required: true }],
    output: [{ name: 'options', selector: '#opts', required: true }],
  });
}

describe('buildOperationUrl', () => {
  it('substitutes path params and appends query params, encoding values', () => {
    const client = new GhostClient(store, async () => ({ fields: {} }), clock);
    const op = client.define({
      targetId,
      name: 'invoice.lookup',
      description: 'x',
      urlTemplate: '/customers/{customer}/invoices',
      input: [
        { name: 'customer', in: 'path', required: true },
        { name: 'status', in: 'query', required: false },
      ],
      output: [{ name: 'total', selector: '#total', required: true }],
    });
    const url = buildOperationUrl(op, 'http://crm.test', { customer: 'Acme AG', status: 'open' });
    expect(url).toBe('http://crm.test/customers/Acme%20AG/invoices?status=open');
  });

  it('rejects a missing required parameter', () => {
    const client = new GhostClient(store, async () => ({ fields: {} }), clock);
    const op = defineDelivery(client);
    expect(() => buildOperationUrl(op, 'http://crm.test', {})).toThrow(/required/);
  });
});

describe('GhostClient.operation — outcome verification', () => {
  it('verifies a call when all required fields are observed', async () => {
    const reader: PageReader = async (url) => {
      expect(url).toContain('postal=8001');
      return { fields: { options: 'Standard, Express, Same-day' }, evidenceRefs: [] };
    };
    const client = new GhostClient(store, reader, clock);
    defineDelivery(client);

    const result = await client.operation('delivery.options', { postal: '8001' });
    expect(result.verified).toBe(true);
    expect(result.invocation.status).toBe('verified');
    expect(result.output.options).toContain('Same-day');
    expect(store.getOperationByName('delivery.options').verifiedInvocations).toBe(1);
  });

  it('does not claim success when the required field is absent — completing navigation is not enough', async () => {
    // The reader "loaded the page" but the field is not present.
    const reader: PageReader = async () => ({ fields: {}, evidenceRefs: [] });
    const client = new GhostClient(store, reader, clock);
    defineDelivery(client);

    const result = await client.operation('delivery.options', { postal: '0000' });
    expect(result.verified).toBe(false);
    expect(result.invocation.status).toBe('failed');
    expect(result.invocation.missingFields).toEqual(['options']);
    expect(store.getOperationByName('delivery.options').verifiedInvocations).toBe(0);
  });

  it('records an invocation and its evidence for every call', async () => {
    const reader: PageReader = async () => ({ fields: { options: 'Standard' }, evidenceRefs: [] });
    const client = new GhostClient(store, reader, clock);
    const op = defineDelivery(client);
    await client.operation('delivery.options', { postal: '1201' });
    const invocations = store.listInvocations(op.id);
    expect(invocations).toHaveLength(1);
    expect(invocations[0]!.url).toContain('postal=1201');
  });

  it('refuses an operation whose navigation the policy denies', async () => {
    // Point the operation at an external origin; the conservative policy denies it.
    const client = new GhostClient(store, async () => ({ fields: {} }), clock);
    client.define({
      targetId,
      name: 'external.read',
      description: 'x',
      urlTemplate: 'http://evil.test/data',
      input: [],
      output: [{ name: 'x', selector: '#x', required: true }],
    });
    await expect(client.operation('external.read')).rejects.toSatisfy(
      (e: unknown) => isRelicError(e) && e.code === 'POLICY_DENIED',
    );
  });
});
