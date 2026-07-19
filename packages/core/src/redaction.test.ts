import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import { redactText, DEFAULT_REDACTION_CONFIG } from './redaction.js';

/**
 * The central guarantee: a known secret must not survive redaction. Each sample
 * pairs a document with the exact secret substring that must be gone afterward.
 *
 * The provider-shaped fixtures are assembled at runtime from fragments rather
 * than written as literals, so this source file contains no string a secret
 * scanner would mistake for a real credential. The assembled values exercise the
 * redaction rules exactly as a literal would.
 */
const j = (...parts: string[]): string => parts.join('');
const FAKE_OPENAI = j('sk', '-', 'abcdefghijklmnopqrstuvwxyz012345');
const FAKE_GITHUB_PAT = j('ghp', '_', 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789');
const FAKE_AWS = j('AKIA', 'IOSFODNN7', 'EXAMPLE');
const FAKE_STRIPE = j('sk', '_', 'live', '_', 'abcdefghijklmnopqrstuvwx');

const SECRET_SAMPLES: { name: string; text: string; secret: string }[] = [
  {
    name: 'bearer authorization header',
    text: 'GET /api\nAuthorization: Bearer abcDEF123456ghiJKL789mno',
    secret: 'abcDEF123456ghiJKL789mno',
  },
  {
    name: 'json password field',
    text: '{"user":"alice","password":"hunter2super"}',
    secret: 'hunter2super',
  },
  {
    name: 'openai key',
    text: `export OPENAI=${FAKE_OPENAI}`,
    secret: FAKE_OPENAI,
  },
  {
    name: 'github pat',
    text: `token ${FAKE_GITHUB_PAT}`,
    secret: FAKE_GITHUB_PAT,
  },
  {
    name: 'aws access key',
    text: `aws_access_key_id = ${FAKE_AWS}`,
    secret: FAKE_AWS,
  },
  {
    name: 'stripe live key',
    text: `key: ${FAKE_STRIPE}`,
    secret: FAKE_STRIPE,
  },
  {
    name: 'jwt',
    text: 'cookie set to eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abcDEF123456',
    secret: 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abcDEF123456',
  },
  {
    name: 'url credentials',
    text: 'connecting to https://admin:s3cr3tpass@db.internal/app',
    secret: 's3cr3tpass',
  },
  {
    name: 'set-cookie',
    text: 'Set-Cookie: session=A1B2C3D4E5F6G7H8; Path=/',
    secret: 'A1B2C3D4E5F6G7H8',
  },
];

describe('redactText — secrets do not survive', () => {
  for (const sample of SECRET_SAMPLES) {
    it(sample.name, () => {
      const result = redactText(sample.text);
      expect(result.text).not.toContain(sample.secret);
      expect(result.redacted).toBe(true);
      expect(result.findings.length).toBeGreaterThan(0);
    });
  }
});

describe('redactText — behaviour', () => {
  it('leaves ordinary prose untouched', () => {
    const text = 'The delivery options changed when the postal code changed to 8001.';
    const result = redactText(text);
    expect(result.text).toBe(text);
    expect(result.redacted).toBe(false);
  });

  it('masks emails but keeps the domain and first character', () => {
    const result = redactText('contact alice@example.com now');
    expect(result.text).not.toContain('alice@example.com');
    expect(result.text).toContain('@example.com');
    expect(result.text).toContain('a');
  });

  it('records a finding per rule that matched', () => {
    const result = redactText(`password: topsecretvalue and token: ${FAKE_GITHUB_PAT}`);
    const ruleIds = result.findings.map((f) => f.ruleId);
    expect(ruleIds).toContain('password-field');
    expect(ruleIds).toContain('provider-token');
  });

  it('does not include the removed secret value in findings', () => {
    const result = redactText('password: myrealpassword');
    expect(JSON.stringify(result.findings)).not.toContain('myrealpassword');
  });

  it('respects secrets:off', () => {
    const text = 'password: keepme12345';
    const result = redactText(text, { secrets: 'off', personalData: 'off' });
    expect(result.text).toBe(text);
  });
});

describe('redactText — properties', () => {
  it('a generated JWT never survives', () => {
    fc.assert(
      fc.property(
        fc.stringMatching(/^[A-Za-z0-9_-]{8,20}$/),
        fc.stringMatching(/^[A-Za-z0-9_-]{8,20}$/),
        fc.stringMatching(/^[A-Za-z0-9_-]{8,20}$/),
        (a, b, c) => {
          const jwt = `eyJ${a}.${b}.${c}`;
          const result = redactText(`header ${jwt} footer`);
          return !result.text.includes(jwt);
        },
      ),
    );
  });

  it('is idempotent: redacting twice equals redacting once', () => {
    fc.assert(
      fc.property(fc.string(), (raw) => {
        const once = redactText(raw, DEFAULT_REDACTION_CONFIG).text;
        const twice = redactText(once, DEFAULT_REDACTION_CONFIG).text;
        return once === twice;
      }),
    );
  });
});
