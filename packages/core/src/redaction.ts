/**
 * Redaction runs over evidence text before anything touches disk. It removes
 * secrets and masks personal data, replacing each match with a marker and
 * recording what was removed — the rule, its category, and a count — but never
 * the removed value itself. Because redaction happens before storage, secrets
 * never land on disk in the clear.
 *
 * The rule set is deliberately conservative and targeted. It favours precise
 * patterns for known secret shapes over broad entropy heuristics, so it rarely
 * mangles ordinary content, and it errs toward removing a suspected secret
 * rather than preserving it.
 */

export type RedactionCategory = 'secret' | 'personal-data';

export type RedactionMode = 'strict' | 'off';
export type PersonalDataMode = 'mask' | 'off';

export interface RedactionConfig {
  /** Secret handling. `strict` is the default and the only safe choice for stored evidence. */
  readonly secrets: RedactionMode;
  /** Personal-data handling. `mask` replaces values with a shape-preserving marker. */
  readonly personalData: PersonalDataMode;
}

export const DEFAULT_REDACTION_CONFIG: RedactionConfig = {
  secrets: 'strict',
  personalData: 'mask',
};

export interface RedactionRule {
  readonly id: string;
  readonly category: RedactionCategory;
  readonly description: string;
  readonly pattern: RegExp;
  /** Build the replacement for a match. `groups` are the regex capture groups. */
  readonly replace: (match: string, groups: (string | undefined)[]) => string;
}

export interface RedactionFinding {
  readonly ruleId: string;
  readonly category: RedactionCategory;
  readonly count: number;
}

export interface RedactionResult {
  readonly text: string;
  readonly findings: RedactionFinding[];
  /** True when at least one rule matched. */
  readonly redacted: boolean;
}

function marker(kind: string): string {
  return `«REDACTED:${kind}»`;
}

/**
 * Secret rules. Ordered so that structural rules (headers, key-value pairs)
 * run before generic token rules, keeping surrounding context readable.
 */
const SECRET_RULES: RedactionRule[] = [
  {
    id: 'authorization-header',
    category: 'secret',
    description: 'HTTP Authorization header value',
    pattern: /(authorization"?\s*[:=]\s*"?)(bearer\s+|basic\s+)?[A-Za-z0-9._\-+/=]{8,}/gi,
    replace: (_m, g) => `${g[0] ?? ''}${g[1] ?? ''}${marker('secret:authorization')}`,
  },
  {
    id: 'set-cookie',
    category: 'secret',
    description: 'Cookie or Set-Cookie header value',
    pattern: /((?:set-)?cookie"?\s*[:=]\s*"?)[^\r\n";]{4,}/gi,
    replace: (_m, g) => `${g[0] ?? ''}${marker('secret:cookie')}`,
  },
  {
    id: 'basic-auth-url',
    category: 'secret',
    description: 'Credentials embedded in a URL',
    pattern: /(https?:\/\/)[^/\s:@]+:[^/\s:@]+@/gi,
    replace: (_m, g) => `${g[0] ?? ''}${marker('secret:url-credentials')}@`,
  },
  {
    id: 'private-key-block',
    category: 'secret',
    description: 'PEM private key block',
    pattern:
      /-----BEGIN (?:RSA |EC |OPENSSH |DSA |PGP )?PRIVATE KEY-----[\s\S]*?-----END (?:RSA |EC |OPENSSH |DSA |PGP )?PRIVATE KEY-----/g,
    replace: () => marker('secret:private-key'),
  },
  {
    id: 'jwt',
    category: 'secret',
    description: 'JSON Web Token',
    pattern: /eyJ[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{6,}/g,
    replace: () => marker('secret:jwt'),
  },
  {
    id: 'aws-access-key',
    category: 'secret',
    description: 'AWS access key id',
    pattern: /\b(?:AKIA|ASIA|AGPA|AIDA|AROA)[0-9A-Z]{16}\b/g,
    replace: () => marker('secret:aws-key'),
  },
  {
    id: 'provider-token',
    category: 'secret',
    description: 'Provider API token (OpenAI, GitHub, Slack, Stripe, Google)',
    pattern:
      /\b(?:sk-[A-Za-z0-9]{20,}|ghp_[A-Za-z0-9]{20,}|gho_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|xox[baprs]-[A-Za-z0-9-]{10,}|AIza[0-9A-Za-z_-]{20,}|(?:sk|pk|rk)_(?:live|test)_[A-Za-z0-9]{16,})\b/g,
    replace: () => marker('secret:api-token'),
  },
  {
    id: 'password-field',
    category: 'secret',
    description: 'A password/secret/token value in a key/value pair',
    pattern:
      /("?(?:password|passwd|pwd|secret|token|api[_-]?key|access[_-]?token|client[_-]?secret)"?\s*[:=]\s*"?)([^\s"',}&]{3,})/gi,
    replace: (_m, g) => `${g[0] ?? ''}${marker('secret:credential')}`,
  },
];

/** Personal-data rules. Masked to preserve shape without exposing values. */
const PERSONAL_DATA_RULES: RedactionRule[] = [
  {
    id: 'email',
    category: 'personal-data',
    description: 'Email address',
    pattern: /\b([A-Za-z0-9._%+-])[A-Za-z0-9._%+-]*(@[A-Za-z0-9.-]+\.[A-Za-z]{2,})\b/g,
    replace: (_m, g) => `${g[0] ?? ''}${marker('pii:email-local')}${g[1] ?? ''}`,
  },
  {
    id: 'credit-card',
    category: 'personal-data',
    description: 'Payment-card-shaped number',
    pattern: /\b(?:\d[ -]?){13,19}\b/g,
    replace: (m) => {
      const digits = m.replace(/[^\d]/g, '');
      if (digits.length < 13 || digits.length > 19) return m;
      return `${marker('pii:card')}${digits.slice(-4)}`;
    },
  },
];

function applyRules(
  input: string,
  rules: RedactionRule[],
): { text: string; findings: RedactionFinding[] } {
  let text = input;
  const findings: RedactionFinding[] = [];
  for (const rule of rules) {
    let count = 0;
    text = text.replace(rule.pattern, (match, ...rest) => {
      // `rest` ends with (offset, wholeString[, groups]); keep only capture groups.
      const groups = rest.slice(0, -2).filter((g) => typeof g === 'string' || g === undefined) as (
        string | undefined
      )[];
      const replacement = rule.replace(match, groups);
      if (replacement !== match) count += 1;
      return replacement;
    });
    if (count > 0) {
      findings.push({ ruleId: rule.id, category: rule.category, count });
    }
  }
  return { text, findings };
}

/** Redact secrets and, when configured, mask personal data in a text string. */
export function redactText(
  input: string,
  config: RedactionConfig = DEFAULT_REDACTION_CONFIG,
): RedactionResult {
  const findings: RedactionFinding[] = [];
  let text = input;

  if (config.secrets === 'strict') {
    const result = applyRules(text, SECRET_RULES);
    text = result.text;
    findings.push(...result.findings);
  }
  if (config.personalData === 'mask') {
    const result = applyRules(text, PERSONAL_DATA_RULES);
    text = result.text;
    findings.push(...result.findings);
  }

  return { text, findings, redacted: findings.length > 0 };
}

/** The rule identifiers Relic ships, for documentation and policy display. */
export function redactionRuleCatalogue(): {
  id: string;
  category: RedactionCategory;
  description: string;
}[] {
  return [...SECRET_RULES, ...PERSONAL_DATA_RULES].map((r) => ({
    id: r.id,
    category: r.category,
    description: r.description,
  }));
}
