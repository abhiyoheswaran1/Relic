import { createId, RelicError, systemClock, type Clock } from '@relic/core';
import {
  type SemanticOperation,
  type OperationInvocation,
  type InvocationStatus,
  INVOCATION_SCHEMA_VERSION,
} from '@relic/domain';
import { decide, type ExplorationPolicy } from '@relic/policy';
import type { ProjectStore } from '@relic/storage';
import { buildOperationUrl } from './url.js';

/**
 * The operation executor. It runs a semantic operation by building its URL,
 * reading the declared output fields, and then verifying the outcome — a call
 * "succeeds" only when the fields it promised were actually observed. Completing
 * the navigation is not enough; the Ghost API verifies the result, so a verified
 * status means the business fact was seen, not merely that a page loaded.
 *
 * The page read is injected as a `PageReader`, so the differential logic and
 * verification are deterministic and testable without a browser, and the
 * executor stays independent of any one reading mechanism.
 */

export interface FieldReadResult {
  /** Field values keyed by field name; a missing or empty field means not found. */
  fields: Record<string, string>;
  /** Optional evidence object ids the reader captured for this call. */
  evidenceRefs?: string[];
}

export type PageReader = (
  url: string,
  fields: SemanticOperation['output'],
) => Promise<FieldReadResult>;

export interface CallOptions {
  reader: PageReader;
  clock?: Clock;
}

export interface CallResult {
  invocation: OperationInvocation;
  /** The verified output. Present only when the invocation status is verified. */
  output: Record<string, string>;
  verified: boolean;
}

export async function callOperation(
  store: ProjectStore,
  operation: SemanticOperation,
  input: Record<string, string>,
  options: CallOptions,
): Promise<CallResult> {
  if (operation.kind !== 'read') {
    throw new RelicError(
      'POLICY_DENIED',
      `Only read operations are supported; "${operation.name}" is ${operation.kind}`,
      {
        operation: operation.name,
      },
    );
  }

  const clock = options.clock ?? systemClock;
  const target = store.getTarget(operation.targetId);
  if (!target.baseUrl) {
    throw new RelicError('VALIDATION_FAILED', 'Operation target has no base URL', {
      target: target.id,
    });
  }

  const policy: ExplorationPolicy = store.getPolicy();
  const url = buildOperationUrl(operation, target.baseUrl, input);

  const external = new URL(url).origin !== new URL(target.baseUrl).origin;
  const decision = decide(policy, { type: 'navigate', external });
  if (decision.effect !== 'allow') {
    throw new RelicError(
      'POLICY_DENIED',
      `Operation navigation not permitted: ${decision.reason}`,
      {
        url,
        ruleId: decision.ruleId,
      },
    );
  }

  const read = await options.reader(url, operation.output);
  const output = read.fields;

  // Verification: every required output field must be present and non-empty.
  const missingFields = operation.output
    .filter((f) => f.required)
    .filter((f) => {
      const value = output[f.name];
      return value === undefined || value.trim() === '';
    })
    .map((f) => f.name);

  let status: InvocationStatus;
  let reason: string;
  if (missingFields.length === 0) {
    status = 'verified';
    reason = 'All required output fields were observed.';
  } else if (missingFields.length < operation.output.filter((f) => f.required).length) {
    status = 'unverified';
    reason = `Some required fields were not observed: ${missingFields.join(', ')}.`;
  } else {
    status = 'failed';
    reason = `No required fields were observed. The operation may not apply to this input, or the target changed.`;
  }

  const invocation: OperationInvocation = store.saveInvocation({
    id: createId('invocation'),
    schemaVersion: INVOCATION_SCHEMA_VERSION,
    projectId: operation.projectId,
    operationId: operation.id,
    input,
    url,
    output,
    status,
    missingFields,
    reason,
    evidenceRefs: read.evidenceRefs ?? [],
    ranAt: clock.now(),
  });

  return { invocation, output, verified: status === 'verified' };
}
