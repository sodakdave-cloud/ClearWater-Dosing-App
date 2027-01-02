export type ContentEditKind = 'why' | 'info' | 'instructions' | 'url';

export interface ContentEditTarget {
  key: string;
  label: string;
  kind: ContentEditKind;
  currentValue: string;
  defaultValue: string;
  isMultilineSteps?: boolean;
}

const CONTENT_OVERRIDES_STORAGE_KEY = 'cw_admin_content_overrides_v1';

export function slugifyOverrideKey(input: string): string {
  return (
    input
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 64) || 'item'
  );
}

export function loadCachedContentOverrides(): Record<string, string> {
  try {
    const raw = window.localStorage.getItem(CONTENT_OVERRIDES_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof k === 'string' && typeof v === 'string' && k.trim() && v.trim()) {
        out[k.trim()] = v;
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function saveCachedContentOverrides(overrides: Record<string, string>): void {
  try {
    window.localStorage.setItem(CONTENT_OVERRIDES_STORAGE_KEY, JSON.stringify(overrides));
  } catch {
    // Ignore restricted storage errors
  }
}
