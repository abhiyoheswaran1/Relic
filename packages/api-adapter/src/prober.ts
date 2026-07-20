import { RelicError } from '@relic/core';
import { decide, type ExplorationPolicy } from '@relic/policy';
import type { ProjectStore } from '@relic/storage';

/**
 * The read-only HTTP prober. It issues a safe request (GET or HEAD) to an
 * authorised API and records the exchange as redacted evidence. Mutating methods
 * are refused before any request is made, so reconstructing a contract can never
 * change the system. Authorization and cookie headers are never stored: the
 * evidence store's redaction runs over the captured exchange, and the prober
 * additionally strips credential headers before recording.
 */

export interface ProbeResult {
  method: string;
  url: string;
  status: number;
  contentType: string;
  /** Parsed JSON body when the response was JSON; otherwise undefined. */
  json?: unknown;
  /** Response header names present (values redacted). */
  headerNames: string[];
  paginationSignal: boolean;
  rateLimitSignal: boolean;
  evidenceId: string;
}

const SAFE_METHODS = new Set(['GET', 'HEAD']);
const REDACT_REQUEST_HEADERS = new Set([
  'authorization',
  'cookie',
  'x-api-key',
  'proxy-authorization',
]);

function detectPagination(headerNames: string[], body: unknown): boolean {
  if (headerNames.some((h) => h === 'link' || h.startsWith('x-page') || h.startsWith('x-total')))
    return true;
  if (body && typeof body === 'object') {
    const keys = Object.keys(body as Record<string, unknown>).map((k) => k.toLowerCase());
    return keys.some((k) =>
      ['next', 'next_page', 'nextpage', 'cursor', 'page', 'total', 'has_more'].includes(k),
    );
  }
  return false;
}

function detectRateLimit(headerNames: string[]): boolean {
  return headerNames.some(
    (h) => h.startsWith('x-ratelimit') || h.startsWith('ratelimit') || h === 'retry-after',
  );
}

export interface ProbeOptions {
  method?: 'GET' | 'HEAD';
  headers?: Record<string, string>;
  sessionId?: string;
  timeoutMs?: number;
}

export async function probe(
  store: ProjectStore,
  baseUrl: string,
  path: string,
  options: ProbeOptions = {},
): Promise<ProbeResult> {
  const method = options.method ?? 'GET';
  if (!SAFE_METHODS.has(method)) {
    throw new RelicError('POLICY_DENIED', `Only read-only methods are allowed; refused ${method}`, {
      method,
    });
  }

  const url = new URL(path, baseUrl).toString();
  const policy: ExplorationPolicy = store.getPolicy();
  const external = new URL(url).origin !== new URL(baseUrl).origin;
  const decision = decide(policy, { type: 'request', external });
  if (decision.effect !== 'allow') {
    throw new RelicError('POLICY_DENIED', `Probe not permitted: ${decision.reason}`, {
      url,
      ruleId: decision.ruleId,
    });
  }

  // Strip credential headers before the request is recorded anywhere.
  const safeHeaders: Record<string, string> = {};
  for (const [k, v] of Object.entries(options.headers ?? {})) {
    if (!REDACT_REQUEST_HEADERS.has(k.toLowerCase())) safeHeaders[k] = v;
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), options.timeoutMs ?? 15_000);
  let response: Response;
  try {
    response = await fetch(url, {
      method,
      headers: safeHeaders,
      signal: controller.signal,
      redirect: 'manual',
    });
  } catch (error) {
    throw new RelicError(
      'IO_FAILED',
      `Probe request failed: ${String(error)}`,
      { url },
      { cause: error },
    );
  } finally {
    clearTimeout(timeout);
  }

  const contentType = response.headers.get('content-type') ?? '';
  const headerNames = [...response.headers.keys()].map((h) => h.toLowerCase());

  let json: unknown;
  let bodyText = '';
  if (method === 'GET') {
    bodyText = await response.text();
    if (contentType.includes('json')) {
      try {
        json = JSON.parse(bodyText);
      } catch {
        json = undefined;
      }
    }
  }

  // Record the exchange as evidence (redaction runs over the stored text).
  const exchange = {
    request: { method, url, headers: safeHeaders },
    response: {
      status: response.status,
      contentType,
      headerNames,
      body: bodyText.slice(0, 20_000),
    },
  };
  const { evidence } = store.recordEvidence({
    kind: 'http-exchange',
    mediaType: 'application/json',
    content: JSON.stringify(exchange),
    ...(options.sessionId !== undefined ? { sessionId: options.sessionId } : {}),
    source: `${method} ${url}`,
  });

  return {
    method,
    url,
    status: response.status,
    contentType,
    ...(json !== undefined ? { json } : {}),
    headerNames,
    paginationSignal: detectPagination(headerNames, json),
    rateLimitSignal: detectRateLimit(headerNames),
    evidenceId: evidence.id,
  };
}
