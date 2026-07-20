import { z } from 'zod';
import { auditFields, idSchema } from './common.js';

/**
 * API archaeology. An `ApiEndpoint` is the reconstructed contract for one
 * operation of an HTTP API, inferred from observed request/response exchanges.
 * Like everything in Relic, it is evidence-backed and honest about how much it
 * has seen: the schema is inferred from real responses, and `observationCount`
 * records how many exchanges support it, so a contract seen once is not
 * presented with the same weight as one seen many times.
 *
 * Inference is read-only. Relic probes with safe methods (GET, HEAD) and never
 * issues a mutating request, so reconstructing a contract cannot change the
 * system it is reconstructing.
 */
export const API_ENDPOINT_SCHEMA_VERSION = 1;

/** An inferred JSON schema fragment. Deliberately small: enough to describe a contract. */
export interface InferredSchema {
  type: 'object' | 'array' | 'string' | 'number' | 'integer' | 'boolean' | 'null' | 'unknown';
  /** For objects: property name -> schema. */
  properties?: Record<string, InferredSchema>;
  /** For objects: which properties were present in every observation. */
  required?: string[];
  /** For arrays: the element schema. */
  items?: InferredSchema;
  /** True when the value was null in at least one observation. */
  nullable?: boolean;
}

// The recursive schema is cast to its hand-written type; exactOptionalPropertyTypes
// makes Zod's `X | undefined` optionals incompatible with the interface's `X?`,
// which is cosmetic here since the runtime shape is identical.
export const inferredSchemaSchema = z.lazy(() =>
  z.object({
    type: z.enum(['object', 'array', 'string', 'number', 'integer', 'boolean', 'null', 'unknown']),
    properties: z.record(z.string(), inferredSchemaSchema).optional(),
    required: z.array(z.string()).optional(),
    items: inferredSchemaSchema.optional(),
    nullable: z.boolean().optional(),
  }),
) as unknown as z.ZodType<InferredSchema>;

export const apiResponseModelSchema = z.object({
  status: z.number().int(),
  /** Distinct content types observed for this status. */
  contentTypes: z.array(z.string()),
  /** The inferred body schema for this status, when the body was JSON. */
  schema: inferredSchemaSchema.optional(),
  observationCount: z.number().int().positive(),
});
export type ApiResponseModel = z.infer<typeof apiResponseModelSchema>;

export const apiEndpointSchema = z.object({
  id: idSchema('apiEndpoint'),
  schemaVersion: z.literal(API_ENDPOINT_SCHEMA_VERSION),
  projectId: idSchema('project'),
  targetId: idSchema('target'),
  method: z.enum(['GET', 'HEAD']),
  /** Path relative to the API base, with `{param}` placeholders for path segments. */
  pathTemplate: z.string().min(1),
  /** Query parameter names observed on this endpoint. */
  queryParams: z.array(z.string()),
  /** One model per observed status code. */
  responses: z.array(apiResponseModelSchema),
  /** Signals observed in responses. */
  signals: z.object({
    pagination: z.boolean(),
    rateLimit: z.boolean(),
  }),
  observationCount: z.number().int().nonnegative(),
  evidenceRefs: z.array(idSchema('evidence')),
  ...auditFields,
});
export type ApiEndpoint = z.infer<typeof apiEndpointSchema>;
