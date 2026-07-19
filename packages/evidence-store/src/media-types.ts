/**
 * Which stored media types Relic can redact. Redaction operates on text, so
 * textual and structured-text types pass through the pipeline. Binary evidence
 * (images, archives) is stored as-is and marked as not redacted, so the record
 * never implies a guarantee the pipeline did not make.
 */
const REDACTABLE_PREFIXES = ['text/'];
const REDACTABLE_EXACT = new Set([
  'application/json',
  'application/xml',
  'application/javascript',
  'application/x-www-form-urlencoded',
  'application/x-ndjson',
  'image/svg+xml',
]);
const REDACTABLE_SUFFIXES = ['+json', '+xml'];

export function isRedactableMediaType(mediaType: string): boolean {
  const base = mediaType.split(';', 1)[0]?.trim().toLowerCase() ?? '';
  if (REDACTABLE_PREFIXES.some((p) => base.startsWith(p))) return true;
  if (REDACTABLE_EXACT.has(base)) return true;
  return REDACTABLE_SUFFIXES.some((s) => base.endsWith(s));
}
