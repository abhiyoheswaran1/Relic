import { createId, systemClock, type Clock } from '@relic/core';
import {
  semanticOperationSchema,
  OPERATION_SCHEMA_VERSION,
  type SemanticOperation,
  type OperationParam,
  type OperationOutputField,
} from '@relic/domain';
import type { ProjectStore } from '@relic/storage';
import { callOperation, type PageReader, type CallResult } from './executor.js';

/**
 * GhostClient is the stable programmatic surface over a system that may lack a
 * formal API. It exposes semantic operations by name:
 *
 *   const client = new GhostClient(store, reader);
 *   const result = await client.operation('delivery.options', { postal: '8001' });
 *
 * Every call is verified and recorded, so the result carries not just the output
 * but whether Relic could confirm it.
 */
export interface DefineOperationInput {
  targetId: string;
  name: string;
  description: string;
  urlTemplate: string;
  input: OperationParam[];
  output: OperationOutputField[];
  preconditions?: string[];
  knownFailureStates?: string[];
  requireAllFields?: boolean;
  inferenceId?: string;
}

export class GhostClient {
  constructor(
    private readonly store: ProjectStore,
    private readonly reader: PageReader,
    private readonly clock: Clock = systemClock,
  ) {}

  /** Define (or update) a semantic operation. */
  define(input: DefineOperationInput): SemanticOperation {
    const now = this.clock.now();
    const operation: SemanticOperation = semanticOperationSchema.parse({
      id: createId('operation'),
      schemaVersion: OPERATION_SCHEMA_VERSION,
      projectId: this.store.getProject().id,
      targetId: input.targetId,
      name: input.name,
      description: input.description,
      kind: 'read',
      urlTemplate: input.urlTemplate,
      input: input.input,
      output: input.output,
      preconditions: input.preconditions ?? [],
      sideEffects: 'none',
      idempotent: true,
      verification: { requireAllFields: input.requireAllFields ?? true },
      knownFailureStates: input.knownFailureStates ?? [],
      verifiedInvocations: 0,
      ...(input.inferenceId !== undefined ? { inferenceId: input.inferenceId } : {}),
      createdAt: now,
      updatedAt: now,
    });
    return this.store.saveOperation(operation);
  }

  /** Invoke an operation by name and return the verified result. */
  async operation(name: string, input: Record<string, string> = {}): Promise<CallResult> {
    const operation = this.store.getOperationByName(name);
    return callOperation(this.store, operation, input, { reader: this.reader, clock: this.clock });
  }

  list(): SemanticOperation[] {
    return this.store.listOperations();
  }
}
