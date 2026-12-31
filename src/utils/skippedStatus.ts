export const SKIPPED_PREFIX = '[SKIPPED]';

export function isSkippedText(text?: string | null): boolean {
  return typeof text === 'string' && /^\[SKIPPED\]/i.test(text.trim());
}

export function stripSkippedPrefix(text?: string | null): string {
  if (typeof text !== 'string') return '';
  return text.trim().replace(/^\[SKIPPED\]\s*/i, '').trim();
}

export function formatSkippedText(reason?: string | null): string {
  const cleaned = stripSkippedPrefix(reason);
  return cleaned ? `${SKIPPED_PREFIX} ${cleaned}` : SKIPPED_PREFIX;
}
