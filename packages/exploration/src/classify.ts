import type { ExplorationPolicy } from '@relic/policy';

/**
 * Classify a discovered link before the explorer decides what to do with it.
 * Safe links (same-origin navigation that does not look sensitive) may be
 * followed. Sensitive links — anything whose URL or label suggests a
 * confirmation-required action — are deferred to a human, never followed
 * autonomously. External links are recorded but not followed. This is the
 * safety gate that keeps autonomous exploration within bounds.
 */
export type LinkClass =
  | { effect: 'follow' }
  | { effect: 'queue'; category: string; reason: string }
  | { effect: 'external' };

/** Words in a URL or link text that suggest a state-changing or sensitive action. */
const SENSITIVE_HINTS: { category: string; patterns: RegExp[] }[] = [
  { category: 'delete', patterns: [/\bdelete\b/i, /\bremove\b/i, /\bdestroy\b/i, /\btrash\b/i] },
  {
    category: 'submit_payment',
    patterns: [/\bpay\b/i, /\bcheckout\b/i, /\bpurchase\b/i, /\bbilling\b/i],
  },
  {
    category: 'send_message',
    patterns: [/\bsend\b/i, /\bemail\b/i, /\bmessage\b/i, /\bnotify\b/i],
  },
  { category: 'invite_user', patterns: [/\binvite\b/i, /\badd[-_]?user\b/i] },
  {
    category: 'change_permissions',
    patterns: [/\bpermission/i, /\brole/i, /\baccess[-_]?control/i, /\bgrant\b/i],
  },
  { category: 'sign_out', patterns: [/\blogout\b/i, /\bsign[-_]?out\b/i, /\bsignout\b/i] },
  {
    category: 'mutation',
    patterns: [/\bcreate\b/i, /\bedit\b/i, /\bupdate\b/i, /\bnew\b/i, /\bsave\b/i],
  },
];

export function classifyLink(
  policy: ExplorationPolicy,
  origin: string,
  link: { url: string; label: string },
): LinkClass {
  let linkOrigin: string;
  try {
    linkOrigin = new URL(link.url).origin;
  } catch {
    return { effect: 'external' };
  }
  if (linkOrigin !== origin) return { effect: 'external' };

  const haystack = `${link.url} ${link.label}`.toLowerCase();
  for (const hint of SENSITIVE_HINTS) {
    if (hint.patterns.some((p) => p.test(haystack))) {
      // Only defer categories the policy actually wants confirmation for, plus
      // the always-sensitive sign-out and mutation classes.
      const wantsConfirmation =
        policy.requireConfirmationFor.includes(hint.category) ||
        hint.category === 'sign_out' ||
        hint.category === 'mutation';
      if (wantsConfirmation) {
        return {
          effect: 'queue',
          category: hint.category,
          reason: `link matches sensitive category "${hint.category}"`,
        };
      }
    }
  }
  return { effect: 'follow' };
}
