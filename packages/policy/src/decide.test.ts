import { describe, it, expect } from 'vitest';
import { createId } from '@relic/core';
import { decide, defaultExplorationPolicy, applyPolicyYaml, policyToYaml } from './index.js';

const policy = defaultExplorationPolicy({
  id: createId('policy'),
  projectId: createId('project'),
  timestamp: '2026-07-19T12:00:00.000Z',
});

describe('decide — conservative defaults', () => {
  it('allows a plain read/navigate', () => {
    expect(decide(policy, { type: 'navigate' }).effect).toBe('allow');
  });

  it('denies mutations because they are off by default', () => {
    const d = decide(policy, { type: 'submit', mutating: true });
    expect(d.effect).toBe('deny');
    expect(d.ruleId).toBe('permissions.mutations');
  });

  it('denies destructive actions', () => {
    const d = decide(policy, { type: 'delete', destructive: true });
    expect(d.effect).toBe('deny');
    expect(d.ruleId).toBe('permissions.destructive');
  });

  it('denies external navigation', () => {
    expect(decide(policy, { type: 'navigate', external: true }).effect).toBe('deny');
  });

  it('confirms a sensitive category that is otherwise allowed', () => {
    const d = decide(policy, { type: 'click', category: 'invite_user' });
    expect(d.effect).toBe('confirm');
  });

  it('lets a disabled permission win over a confirmation category', () => {
    // deleting is both destructive and in the confirmation list: deny wins.
    const d = decide(policy, { type: 'delete', category: 'delete', destructive: true });
    expect(d.effect).toBe('deny');
  });
});

describe('decide — budgets and rate limits', () => {
  it('denies when depth exceeds the limit', () => {
    expect(decide(policy, { type: 'navigate' }, { depth: 9 }).ruleId).toBe('limits.depth');
  });
  it('denies when the action budget is exhausted', () => {
    expect(decide(policy, { type: 'navigate' }, { actionsSoFar: 500 }).ruleId).toBe(
      'limits.actions',
    );
  });
  it('denies when the rate limit is reached', () => {
    expect(decide(policy, { type: 'navigate' }, { requestsInLastMinute: 30 }).ruleId).toBe(
      'limits.rate',
    );
  });
  it('allows just under the limits', () => {
    expect(
      decide(
        policy,
        { type: 'navigate' },
        { depth: 8, actionsSoFar: 499, requestsInLastMinute: 29 },
      ).effect,
    ).toBe('allow');
  });
});

describe('policy YAML round-trip', () => {
  it('serialises and re-applies without changing the editable fields', () => {
    const yaml = policyToYaml(policy);
    const reapplied = applyPolicyYaml(policy, yaml, '2026-07-20T00:00:00.000Z');
    expect(reapplied.mode).toBe(policy.mode);
    expect(reapplied.limits).toEqual(policy.limits);
    expect(reapplied.permissions).toEqual(policy.permissions);
    expect(reapplied.updatedAt).toBe('2026-07-20T00:00:00.000Z');
    expect(reapplied.id).toBe(policy.id);
  });

  it('rejects an invalid edited document', () => {
    const bad = policyToYaml(policy).replace('maxDepth: 8', 'maxDepth: -3');
    expect(() => applyPolicyYaml(policy, bad, '2026-07-20T00:00:00.000Z')).toThrow();
  });

  it('rejects a document that enables mutations with a non-boolean', () => {
    const bad = policyToYaml(policy).replace('allowMutations: false', 'allowMutations: maybe');
    expect(() => applyPolicyYaml(policy, bad, '2026-07-20T00:00:00.000Z')).toThrow();
  });
});
