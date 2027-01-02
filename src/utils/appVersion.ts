export const APP_VERSION_OVERRIDE_KEY = 'app-version:current';

export const BUILD_APP_VERSION: string =
  typeof __APP_VERSION__ === 'string' && __APP_VERSION__.trim()
    ? __APP_VERSION__.trim().replace(/^v/i, '')
    : '1.0.0';

export const BUILD_APP_ID: string =
  typeof __APP_BUILD_ID__ === 'string' && __APP_BUILD_ID__.trim()
    ? __APP_BUILD_ID__.trim()
    : 'dev';

export type VersionBumpPart = 'patch' | 'minor' | 'major';

export interface ResolvedAppVersion {
  version: string;
  buildId: string;
  isCustom: boolean;
  displayText: string;
}

export function normalizeSemver(raw: string | undefined | null): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const cleaned = raw.trim().replace(/^v/i, '');
  const match = cleaned.match(/^(\d+)\.(\d+)\.(\d+)(?:-[0-9A-Za-z.-]+)?$/);
  if (!match) return null;
  return cleaned;
}

export function bumpSemver(current: string, part: VersionBumpPart): string {
  const cleaned = current.trim().replace(/^v/i, '');
  const match = cleaned.match(/^(\d+)\.(\d+)\.(\d+)/);
  let major = match ? Number(match[1]) : 1;
  let minor = match ? Number(match[2]) : 0;
  let patch = match ? Number(match[3]) : 0;

  if (part === 'major') {
    major += 1;
    minor = 0;
    patch = 0;
  } else if (part === 'minor') {
    minor += 1;
    patch = 0;
  } else {
    patch += 1;
  }

  return `${major}.${minor}.${patch}`;
}

export function resolveEffectiveAppVersion(
  contentOverrides?: Record<string, string>
): ResolvedAppVersion {
  const rawOverride = contentOverrides?.[APP_VERSION_OVERRIDE_KEY];
  const customSemver = normalizeSemver(rawOverride);
  const version = customSemver ?? BUILD_APP_VERSION;
  const isCustom = Boolean(customSemver && customSemver !== BUILD_APP_VERSION);

  return {
    version,
    buildId: BUILD_APP_ID,
    isCustom,
    displayText: `v${version} · Build ${BUILD_APP_ID}`,
  };
}
