import { RelicError } from '@relic/core';
import type { SemanticOperation } from '@relic/domain';

/**
 * Build the URL for an operation call from its template and the caller's input.
 * Path parameters are substituted into `{name}` placeholders; query parameters
 * are appended. Every required parameter must be supplied, and every supplied
 * value is encoded, so a call cannot smuggle structure into the URL.
 */
export function buildOperationUrl(
  operation: SemanticOperation,
  baseUrl: string,
  input: Record<string, string>,
): string {
  for (const param of operation.input) {
    if (param.required && (input[param.name] === undefined || input[param.name] === '')) {
      throw new RelicError('VALIDATION_FAILED', `Missing required parameter "${param.name}"`, {
        operation: operation.name,
        param: param.name,
      });
    }
  }

  let path = operation.urlTemplate;
  const query = new URLSearchParams();

  for (const param of operation.input) {
    const value = input[param.name];
    if (value === undefined) continue;
    if (param.in === 'path') {
      path = path.split(`{${param.name}}`).join(encodeURIComponent(value));
    } else {
      query.set(param.name, value);
    }
  }

  const url = new URL(path, baseUrl);
  for (const [key, value] of query) url.searchParams.set(key, value);
  return url.toString();
}
