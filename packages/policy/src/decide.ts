import type { ExplorationPolicy } from './exploration-policy.js';

/**
 * The policy evaluator. Given a policy, a proposed action, and the current
 * exploration context, it returns one decision: allow, deny, or confirm. Denies
 * come from hard boundaries — disabled permissions, exceeded budgets, rate
 * limits — and cannot be confirmed away. Confirms come from the sensitive-action
 * list. Everything else is allowed.
 *
 * Later phases call this before every action they take against a target. It is
 * pure and deterministic, so its behaviour is fully testable in isolation.
 */

export interface ExplorationAction {
  /** A short action verb, e.g. `navigate`, `click`, `submit`, `download`, `delete`. */
  readonly type: string;
  /** Category matched against the policy's confirmation list, e.g. `delete`. */
  readonly category?: string;
  readonly mutating?: boolean;
  readonly destructive?: boolean;
  readonly external?: boolean;
  readonly download?: boolean;
}

export interface ExplorationContext {
  /** Depth in the exploration tree. */
  readonly depth?: number;
  /** Actions taken so far in this run. */
  readonly actionsSoFar?: number;
  /** Requests sent in the trailing minute. */
  readonly requestsInLastMinute?: number;
}

export type DecisionEffect = 'allow' | 'deny' | 'confirm';

export interface Decision {
  readonly effect: DecisionEffect;
  readonly reason: string;
  /** The rule that produced the decision, for evidence and display. */
  readonly ruleId: string;
}

export function decide(
  policy: ExplorationPolicy,
  action: ExplorationAction,
  context: ExplorationContext = {},
): Decision {
  const { permissions, limits } = policy;

  // Hard denials first: no confirmation can override a disabled permission.
  if (action.destructive && !permissions.allowDestructiveActions) {
    return deny('destructive actions are not permitted by this policy', 'permissions.destructive');
  }
  if (action.mutating && !permissions.allowMutations) {
    return deny('mutations are not permitted by this policy', 'permissions.mutations');
  }
  if (action.external && !permissions.allowExternalNavigation) {
    return deny('external navigation is not permitted by this policy', 'permissions.external');
  }
  if (action.download && !permissions.allowFileDownloads) {
    return deny('file downloads are not permitted by this policy', 'permissions.downloads');
  }

  // Budgets and rate limits.
  if (context.depth !== undefined && context.depth > limits.maxDepth) {
    return deny(
      `exploration depth ${context.depth} exceeds limit ${limits.maxDepth}`,
      'limits.depth',
    );
  }
  if (context.actionsSoFar !== undefined && context.actionsSoFar >= limits.maxActions) {
    return deny(`action budget of ${limits.maxActions} is exhausted`, 'limits.actions');
  }
  if (
    context.requestsInLastMinute !== undefined &&
    context.requestsInLastMinute >= limits.maxRequestsPerMinute
  ) {
    return deny(`rate limit of ${limits.maxRequestsPerMinute}/min reached`, 'limits.rate');
  }

  // Sensitive actions require confirmation.
  if (action.category && policy.requireConfirmationFor.includes(action.category)) {
    return {
      effect: 'confirm',
      reason: `action category "${action.category}" requires confirmation`,
      ruleId: 'confirmation.required',
    };
  }

  return { effect: 'allow', reason: 'within policy', ruleId: 'default.allow' };
}

function deny(reason: string, ruleId: string): Decision {
  return { effect: 'deny', reason, ruleId };
}
