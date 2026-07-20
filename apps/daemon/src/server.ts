import { Hono } from 'hono';
import { hashesEqual } from '@relic/core';
import { buildBehaviourGraph } from '@relic/behaviour-graph';
import { generateAll } from '@relic/artifact-generator';
import type { ProjectStore } from '@relic/storage';

/**
 * The local daemon API. It is read-only in this build: the console inspects a
 * project, it does not mutate it. Every /api route requires the per-project
 * bearer token, the server binds to loopback only (set by the entry point), and
 * evidence bytes are served as plain text so untrusted captured content can
 * never execute on Relic's own origin.
 */

export interface DaemonOptions {
  token: string;
  /** Absolute path to the built console, served at `/`. Optional in dev. */
  consoleDir?: string;
}

const SECURITY_HEADERS: Record<string, string> = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy':
    "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
};

function isTextual(mediaType: string): boolean {
  const base = mediaType.split(';', 1)[0]?.trim().toLowerCase() ?? '';
  return (
    base.startsWith('text/') ||
    base.endsWith('+json') ||
    base.endsWith('+xml') ||
    [
      'application/json',
      'application/xml',
      'application/javascript',
      'application/x-ndjson',
    ].includes(base)
  );
}

export function buildApp(store: ProjectStore, options: DaemonOptions): Hono {
  const app = new Hono();

  app.use('*', async (c, next) => {
    await next();
    for (const [key, value] of Object.entries(SECURITY_HEADERS)) c.header(key, value);
  });

  // Token gate for the data API.
  app.use('/api/*', async (c, next) => {
    if (c.req.path === '/api/health') return next();
    const header = c.req.header('authorization') ?? '';
    const presented = header.startsWith('Bearer ') ? header.slice(7) : '';
    if (presented.length !== options.token.length || !hashesEqual(presented, options.token)) {
      return c.json(
        { ok: false, error: { code: 'UNAUTHORISED', message: 'Missing or invalid token' } },
        401,
      );
    }
    return next();
  });

  app.get('/api/health', (c) => c.json({ ok: true, service: 'relic-daemon' }));

  app.get('/api/overview', (c) => {
    const project = store.getProject();
    const authorisation = store.getAuthorisation();
    const evidence = store.listEvidence();
    const redactedCount = evidence.filter((e) => e.redaction.length > 0).length;
    return c.json({
      project,
      authorised: Boolean(authorisation),
      authorisation,
      policy: store.getPolicy(),
      counts: {
        targets: store.listTargets().length,
        sessions: store.listSessions().length,
        evidence: evidence.length,
        evidenceWithRedactions: redactedCount,
        observations: store.listObservations().length,
        events: store.listEvents().length,
      },
    });
  });

  app.get('/api/project', (c) => c.json(store.getProject()));
  app.get('/api/authorisation', (c) => c.json(store.getAuthorisation() ?? null));
  app.get('/api/policy', (c) => c.json(store.getPolicy()));
  app.get('/api/targets', (c) => c.json(store.listTargets()));
  app.get('/api/sessions', (c) => c.json(store.listSessions()));
  app.get('/api/observations', (c) => c.json(store.listObservations()));
  app.get('/api/events', (c) => c.json(store.listEvents()));
  app.get('/api/evidence', (c) => c.json(store.listEvidence()));
  app.get('/api/graph', (c) => c.json(buildBehaviourGraph(store)));
  app.get('/api/hypotheses', (c) => c.json(store.listHypotheses()));
  app.get('/api/experiments', (c) => c.json(store.listExperiments()));
  app.get('/api/claims', (c) => c.json(store.listInferences()));
  app.get('/api/endpoints', (c) => c.json(store.listApiEndpoints()));
  app.get('/api/exploration', (c) =>
    c.json({
      runs: store.listExplorationRuns(),
      pendingActions: store.pendingQueuedActions(),
    }),
  );
  app.get('/api/operations', (c) =>
    c.json(
      store.listOperations().map((op) => ({
        ...op,
        recentInvocations: store.listInvocations(op.id).slice(-10),
      })),
    ),
  );
  app.get('/api/artifacts', (c) =>
    c.json(
      generateAll(store).map((a) => ({
        path: a.path,
        mediaType: a.mediaType,
        provenance: a.provenance,
        content: a.content,
      })),
    ),
  );

  app.get('/api/evidence/:id', (c) => {
    try {
      return c.json(store.getEvidence(c.req.param('id')));
    } catch {
      return c.json(
        { ok: false, error: { code: 'NOT_FOUND', message: 'Evidence not found' } },
        404,
      );
    }
  });

  // Evidence bytes are served as text/plain (or octet-stream) with nosniff, so a
  // redacted DOM/HTML snapshot is shown as text and never executed.
  app.get('/api/evidence/:id/content', (c) => {
    let evidence;
    try {
      evidence = store.getEvidence(c.req.param('id'));
    } catch {
      return c.json(
        { ok: false, error: { code: 'NOT_FOUND', message: 'Evidence not found' } },
        404,
      );
    }
    const verified = store.verifyEvidence(evidence.id);
    if (!verified.ok) {
      return c.json(
        {
          ok: false,
          error: { code: 'INTEGRITY_FAILED', message: 'Evidence failed integrity check' },
        },
        409,
      );
    }
    const bytes = store.readEvidenceBytes(evidence.id);
    c.header('X-Relic-Media-Type', evidence.mediaType);
    c.header('Content-Disposition', 'inline');
    c.header(
      'Content-Type',
      isTextual(evidence.mediaType) ? 'text/plain; charset=utf-8' : 'application/octet-stream',
    );
    return c.body(bytes as unknown as ArrayBuffer);
  });

  app.get('/api/verify', (c) => {
    const results = store.listEvidence().map((e) => store.verifyEvidence(e.id));
    return c.json({
      ok: results.every((r) => r.ok),
      checked: results.length,
      failed: results.filter((r) => !r.ok),
      projectHash: store.projectContentHash(),
    });
  });

  return app;
}
