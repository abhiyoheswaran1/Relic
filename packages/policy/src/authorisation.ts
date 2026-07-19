import { z } from 'zod';
import { isId } from '@relic/core';

/**
 * AuthorisationDeclaration — the explicit record that a user owns, or is
 * authorised to analyse, a target. A project cannot add a target until it holds
 * a declaration where `authorised` is true and the acknowledgement is present.
 * Relic is for authorised systems only, and this is where that rule lives.
 */
export const AUTHORISATION_SCHEMA_VERSION = 1;

const id = (kind: 'authorisation' | 'project') =>
  z.string().refine((v): boolean => isId(kind, v), { message: `Expected a ${kind} id` });

export const REQUIRED_ACKNOWLEDGEMENT =
  'I own this system or am explicitly authorised to analyse it, and I accept responsibility for staying within that authorisation.';

export const authorisationDeclarationSchema = z.object({
  id: id('authorisation'),
  schemaVersion: z.literal(AUTHORISATION_SCHEMA_VERSION),
  projectId: id('project'),
  /** The target this authorisation covers, by name. */
  targetName: z.string().min(1).max(200),
  /** Who owns the target system. */
  owner: z.string().min(1).max(200),
  /** Who authorised this analysis (may be the same as the owner). */
  authorisedBy: z.string().min(1).max(200),
  environment: z.enum(['local', 'staging', 'production', 'other']),
  /** Must be true for the declaration to permit any target work. */
  authorised: z.literal(true),
  /** The exact acknowledgement text the user affirmed. */
  acknowledgement: z.string().min(1),
  acknowledgedAt: z.string().datetime({ offset: false }),
  scopeNotes: z.string().max(4000).optional(),
  createdAt: z.string().datetime({ offset: false }),
  updatedAt: z.string().datetime({ offset: false }),
});

export type AuthorisationDeclaration = z.infer<typeof authorisationDeclarationSchema>;

/** True when a declaration is valid and permits target work. */
export function permitsTargetWork(declaration: AuthorisationDeclaration): boolean {
  return declaration.authorised === true && declaration.acknowledgement.trim().length > 0;
}
