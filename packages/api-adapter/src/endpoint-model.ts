import { createId, type Clock, systemClock } from '@relic/core';
import {
  type ApiEndpoint,
  type ApiResponseModel,
  API_ENDPOINT_SCHEMA_VERSION,
} from '@relic/domain';
import type { ProjectStore } from '@relic/storage';
import type { ProbeResult } from './prober.js';
import { inferSchema, mergeSchema } from './schema-infer.js';

/**
 * Turn probe results into endpoint contracts. Concrete path segments that look
 * like identifiers (numbers, UUIDs) are replaced with `{id}` placeholders so
 * `/users/1` and `/users/2` become one endpoint, `/users/{id}`. Each response
 * status gets its own model, and repeated observations merge their schemas, so
 * the contract strengthens with evidence rather than being overwritten.
 */

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function templatizePath(pathname: string): string {
  return (
    '/' +
    pathname
      .split('/')
      .filter((s) => s.length > 0)
      .map((seg) => {
        if (/^\d+$/.test(seg)) return '{id}';
        if (UUID_RE.test(seg)) return '{id}';
        return seg;
      })
      .join('/')
  );
}

function endpointKey(method: string, pathTemplate: string): string {
  return `${method} ${pathTemplate}`;
}

/** Fold a probe result into the project's endpoint model, creating or updating it. */
export function recordProbe(
  store: ProjectStore,
  targetId: string,
  result: ProbeResult,
  clock: Clock = systemClock,
): ApiEndpoint {
  const url = new URL(result.url);
  const pathTemplate = templatizePath(url.pathname);
  const method = result.method as 'GET' | 'HEAD';
  const queryParams = [...url.searchParams.keys()];

  const existing = store
    .listApiEndpoints()
    .find((e) => endpointKey(e.method, e.pathTemplate) === endpointKey(method, pathTemplate));

  const now = clock.now();
  const responseSchema = result.json !== undefined ? inferSchema(result.json) : undefined;

  if (!existing) {
    const responses: ApiResponseModel[] = [
      {
        status: result.status,
        contentTypes: result.contentType ? [result.contentType] : [],
        ...(responseSchema ? { schema: responseSchema } : {}),
        observationCount: 1,
      },
    ];
    const endpoint: ApiEndpoint = {
      id: createId('apiEndpoint'),
      schemaVersion: API_ENDPOINT_SCHEMA_VERSION,
      projectId: store.getProject().id,
      targetId,
      method,
      pathTemplate,
      queryParams,
      responses,
      signals: { pagination: result.paginationSignal, rateLimit: result.rateLimitSignal },
      observationCount: 1,
      evidenceRefs: [result.evidenceId],
      createdAt: now,
      updatedAt: now,
    };
    return store.saveApiEndpoint(endpoint);
  }

  // Merge into the existing endpoint.
  const responses = [...existing.responses];
  const match = responses.find((r) => r.status === result.status);
  if (match) {
    if (result.contentType && !match.contentTypes.includes(result.contentType)) {
      match.contentTypes.push(result.contentType);
    }
    match.schema =
      match.schema && responseSchema
        ? mergeSchema(match.schema, responseSchema)
        : (match.schema ?? responseSchema);
    match.observationCount += 1;
  } else {
    responses.push({
      status: result.status,
      contentTypes: result.contentType ? [result.contentType] : [],
      ...(responseSchema ? { schema: responseSchema } : {}),
      observationCount: 1,
    });
  }

  const merged: ApiEndpoint = {
    ...existing,
    queryParams: [...new Set([...existing.queryParams, ...queryParams])],
    responses,
    signals: {
      pagination: existing.signals.pagination || result.paginationSignal,
      rateLimit: existing.signals.rateLimit || result.rateLimitSignal,
    },
    observationCount: existing.observationCount + 1,
    evidenceRefs: [...new Set([...existing.evidenceRefs, result.evidenceId])],
    updatedAt: now,
  };
  return store.saveApiEndpoint(merged);
}
