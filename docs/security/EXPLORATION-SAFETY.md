# Exploration safety

Relic will one day act on live targets: navigating, clicking, and probing to
observe behaviour. That capability is not built yet. The policy engine that will
constrain it is built now, on purpose, so the capability cannot ship without
limits already in place. Nothing in this build acts on a live target.

## The exploration policy

Every project starts from a conservative default policy, defined in
`@relic/policy`. The defaults:

**Mode:** `conservative` (the schema also allows `standard` and `aggressive`).

**Permissions:**

| Permission                | Default | Meaning                                  |
| ------------------------- | ------- | ---------------------------------------- |
| `allowMutations`          | off     | No state-changing actions.               |
| `allowDestructiveActions` | off     | No deletes or other destructive actions. |
| `allowExternalNavigation` | off     | Stay on the authorised target.           |
| `allowFileDownloads`      | on      | Downloads are permitted.                 |

**Budgets:**

- `maxRequestsPerMinute`: 30
- `maxDepth`: 8
- `maxActions`: 500

**Confirmation required for** these sensitive categories: `delete`,
`submit_payment`, `send_message`, `invite_user`, `change_permissions`.

View the active policy with `relic policy show` and change it by editing the
YAML and applying it with `relic policy set --file <path>`.

## The decision evaluator

The evaluator is a pure function:

```
decide(policy, action, context) -> { effect: 'allow' | 'deny' | 'confirm', reason, ruleId }
```

It checks, in order:

1. **Hard denials first.** A destructive, mutating, external, or download action
   whose matching permission is off is denied outright.
2. **Budgets and rate limits.** Exceeding `maxDepth`, exhausting `maxActions`, or
   hitting `maxRequestsPerMinute` is a denial.
3. **Confirmation.** An action whose category is on the confirmation list returns
   `confirm`.
4. Everything else is allowed.

The ordering matters: a hard denial cannot be confirmed away. If a permission is
off or a budget is spent, no confirmation prompt can override it. Confirmation
applies only to actions that are otherwise within policy. Every decision carries
a `reason` and a `ruleId` so it can be recorded as evidence and shown to a
person.

Because `decide()` is pure and deterministic, its behaviour is tested in
isolation, including with property-based tests.

## Why the engine exists before the capability

Building the limits before the thing they limit is deliberate. When the capture
and exploration phases arrive, they call `decide()` before every action rather
than inventing their own checks. The safe defaults are the starting point, and
loosening them is an explicit, recorded policy edit. Until those phases exist,
this engine constrains nothing in production, but it is here, tested, and ready.
