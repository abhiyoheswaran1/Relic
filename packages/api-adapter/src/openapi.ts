import type { ApiEndpoint, InferredSchema } from '@relic/domain';
import type { ProjectStore } from '@relic/storage';

/**
 * Generate a candidate OpenAPI 3.1 document from the reconstructed endpoints.
 * "Candidate" is deliberate: the document describes what Relic observed, not a
 * blessed contract. It is honest about coverage — only observed methods, paths,
 * statuses, and body shapes appear, and the description notes how many
 * observations back each path so a reader can weigh it.
 */

function toOpenApiSchema(schema: InferredSchema): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  switch (schema.type) {
    case 'object': {
      out.type = 'object';
      if (schema.properties) {
        out.properties = Object.fromEntries(
          Object.entries(schema.properties).map(([k, v]) => [k, toOpenApiSchema(v)]),
        );
      }
      if (schema.required && schema.required.length > 0) out.required = schema.required;
      break;
    }
    case 'array':
      out.type = 'array';
      out.items = schema.items ? toOpenApiSchema(schema.items) : {};
      break;
    case 'integer':
      out.type = 'integer';
      break;
    case 'unknown':
      // No type constraint — anything was observed.
      break;
    case 'null':
      out.type = 'null';
      break;
    default:
      out.type = schema.type;
  }
  if (schema.nullable && schema.type !== 'null' && schema.type !== 'unknown') {
    out.nullable = true;
  }
  return out;
}

function pathParams(pathTemplate: string): Record<string, unknown>[] {
  const params: Record<string, unknown>[] = [];
  const matches = pathTemplate.match(/\{([^}]+)\}/g) ?? [];
  for (const m of matches) {
    params.push({
      name: m.slice(1, -1),
      in: 'path',
      required: true,
      schema: { type: 'string' },
    });
  }
  return params;
}

export interface OpenApiDocument {
  openapi: string;
  info: Record<string, unknown>;
  paths: Record<string, Record<string, unknown>>;
  'x-relic': Record<string, unknown>;
}

export function generateOpenApi(store: ProjectStore, targetId: string): OpenApiDocument {
  const project = store.getProject();
  const target = store.getTarget(targetId);
  const endpoints: ApiEndpoint[] = store
    .listApiEndpoints()
    .filter((e) => e.targetId === targetId)
    .sort((a, b) => (a.pathTemplate < b.pathTemplate ? -1 : 1));

  const paths: Record<string, Record<string, unknown>> = {};
  for (const endpoint of endpoints) {
    const path = (paths[endpoint.pathTemplate] ??= {});
    const query = endpoint.queryParams.map((name) => ({
      name,
      in: 'query',
      required: false,
      schema: { type: 'string' },
    }));
    const responses: Record<string, unknown> = {};
    for (const r of endpoint.responses) {
      const content = r.schema
        ? { content: { 'application/json': { schema: toOpenApiSchema(r.schema) } } }
        : {};
      responses[String(r.status)] = {
        description: `Observed ${r.observationCount}×`,
        ...content,
      };
    }
    path[endpoint.method.toLowerCase()] = {
      summary: `${endpoint.method} ${endpoint.pathTemplate}`,
      description: `Reconstructed from ${endpoint.observationCount} observation(s).${
        endpoint.signals.pagination ? ' Pagination signals observed.' : ''
      }${endpoint.signals.rateLimit ? ' Rate-limit signals observed.' : ''}`,
      parameters: [...pathParams(endpoint.pathTemplate), ...query],
      responses,
    };
  }

  return {
    openapi: '3.1.0',
    info: {
      title: `${project.name} — reconstructed API`,
      version: '0.0.0-candidate',
      description:
        'Candidate OpenAPI reconstructed by Relic from observed read-only traffic. It describes ' +
        'what was observed, not a blessed contract. Endpoints, statuses, and schemas appear only ' +
        'where evidence supports them.',
    },
    ...(target.baseUrl ? { servers: [{ url: target.baseUrl }] } : {}),
    paths,
    'x-relic': {
      generatedFrom: 'observed-traffic',
      endpointCount: endpoints.length,
      totalObservations: endpoints.reduce((n, e) => n + e.observationCount, 0),
    },
  };
}
