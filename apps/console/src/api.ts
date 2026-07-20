/**
 * API client for the local daemon. The session token arrives in the URL
 * fragment (never a query string, so it stays out of server logs), is kept in
 * sessionStorage, and is sent as a bearer token on every request.
 */
const TOKEN_KEY = 'relic.token';

export function readTokenFromHash(): void {
  const hash = window.location.hash.replace(/^#/, '');
  const params = new URLSearchParams(hash);
  const token = params.get('token');
  if (token) {
    sessionStorage.setItem(TOKEN_KEY, token);
    history.replaceState(null, '', window.location.pathname);
  }
}

export function getToken(): string | null {
  return sessionStorage.getItem(TOKEN_KEY);
}

export function setToken(token: string): void {
  sessionStorage.setItem(TOKEN_KEY, token);
}

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function request<T>(path: string): Promise<T> {
  const token = getToken();
  const res = await fetch(path, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!res.ok) throw new ApiError(res.status, `${res.status} ${res.statusText}`);
  return (await res.json()) as T;
}

export const api = {
  overview: () => request<import('./types.js').Overview>('/api/overview'),
  evidence: () => request<import('./types.js').EvidenceObject[]>('/api/evidence'),
  observations: () => request<import('./types.js').Observation[]>('/api/observations'),
  graph: () => request<import('./types.js').BehaviourGraph>('/api/graph'),
  claims: () => request<import('./types.js').Inference[]>('/api/claims'),
  artifacts: () => request<import('./types.js').GeneratedArtifact[]>('/api/artifacts'),
  operations: () => request<import('./types.js').SemanticOperation[]>('/api/operations'),
  exploration: () => request<import('./types.js').ExplorationData>('/api/exploration'),
  endpoints: () => request<import('./types.js').ApiEndpoint[]>('/api/endpoints'),
  events: () => request<import('./types.js').RelicEvent[]>('/api/events'),
  verify: () => request<import('./types.js').VerifyReport>('/api/verify'),
  async evidenceContent(id: string): Promise<{ text: string; mediaType: string }> {
    const token = getToken();
    const res = await fetch(`/api/evidence/${id}/content`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!res.ok) throw new ApiError(res.status, `${res.status} ${res.statusText}`);
    return {
      text: await res.text(),
      mediaType: res.headers.get('X-Relic-Media-Type') ?? 'text/plain',
    };
  },
};
