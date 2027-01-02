import { getPacificWallClockParts } from './time';

export const APP_VERSION_OVERRIDE_KEY = 'app-version:current';
export const APP_VERSION_LOCAL_STORAGE_KEY = 'cw_app_version_v1';

// Synced automatically by scripts/bump-version.mjs
export const FALLBACK_APP_VERSION = '1.0.13';

export const BUILD_APP_VERSION: string =
  typeof __APP_VERSION__ === 'string' && __APP_VERSION__.trim()
    ? __APP_VERSION__.trim().replace(/^v+/i, '')
    : FALLBACK_APP_VERSION;

export const BUILD_APP_ID: string =
  typeof __APP_BUILD_ID__ === 'string' && __APP_BUILD_ID__.trim()
    ? __APP_BUILD_ID__.trim()
    : 'dev';

export const BUILD_APP_NUMBER: string =
  typeof __APP_BUILD_NUMBER__ === 'string' && __APP_BUILD_NUMBER__.trim()
    ? __APP_BUILD_NUMBER__.trim()
    : '#1';

export const BUILD_APP_BUILT_AT: string =
  typeof __APP_BUILT_AT__ === 'string' && __APP_BUILT_AT__.trim()
    ? __APP_BUILT_AT__.trim()
    : 'Unknown';

export const BUILD_APP_COMMIT: string =
  typeof __APP_COMMIT__ === 'string' && __APP_COMMIT__.trim()
    ? __APP_COMMIT__.trim()
    : 'Local / Uncommitted';

export const BUILD_APP_BRANCH: string =
  typeof __APP_BRANCH__ === 'string' && __APP_BRANCH__.trim()
    ? __APP_BRANCH__.trim()
    : 'main';

export const BUILD_APP_ENVIRONMENT: string =
  typeof __APP_ENVIRONMENT__ === 'string' && __APP_ENVIRONMENT__.trim()
    ? __APP_ENVIRONMENT__.trim()
    : 'production';

export type VersionBumpPart = 'patch' | 'minor' | 'major';

export interface VersionJsonPayload {
  version: string;
  buildNumber?: number;
  updatedAt?: string;
  builtAt?: string;
}

export interface ResolvedAppVersion {
  version: string;
  updatedAt?: string;
  buildId: string;
  buildNumber: string;
  builtAt: string;
  commit: string;
  branch: string;
  environment: string;
  isCustom: boolean;
  sourceVersion: string;
  displayText: string;
}

/**
 * Strips any leading "v" and validates a version string allowing digits, dots, hyphens, and letters.
 */
export function normalizeVersionString(raw: string | undefined | null): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const cleaned = raw.trim().replace(/^v+/i, '');
  if (!cleaned || cleaned.length > 64) return null;
  if (!/^[0-9A-Za-z][0-9A-Za-z.-]*[0-9A-Za-z]$|^[0-9]$/.test(cleaned)) return null;
  if (/\.\.|--|\.-|-\./.test(cleaned)) return null;
  if (!/\d/.test(cleaned)) return null;
  return cleaned;
}

/** Backwards-compatible alias for version normalization. */
export const normalizeSemver = normalizeVersionString;

interface ParsedVersionParts {
  core: (number | string)[];
  pre: (number | string)[];
}

function parseVersionParts(raw: string): ParsedVersionParts {
  const cleaned = raw.trim().replace(/^v+/i, '');
  const [coreStr, ...rest] = cleaned.split('-');
  const core = coreStr
    .split('.')
    .map((part) => (/^\d+$/.test(part) ? Number(part) : part.toLowerCase()));
  const preStr = rest.join('-');
  const pre = preStr
    ? preStr.split('.').map((token) => (/^\d+$/.test(token) ? Number(token) : token.toLowerCase()))
    : [];
  return { core, pre };
}

/**
 * Compares two version strings numerically segment-by-segment.
 * Returns > 0 if a > b, < 0 if a < b, and 0 if equal.
 */
export function compareVersions(a: string, b: string): number {
  const pa = parseVersionParts(a);
  const pb = parseVersionParts(b);
  const len = Math.max(pa.core.length, pb.core.length);

  for (let i = 0; i < len; i += 1) {
    const va = pa.core[i] ?? 0;
    const vb = pb.core[i] ?? 0;
    if (typeof va === 'number' && typeof vb === 'number') {
      if (va !== vb) return va - vb;
    } else if (typeof va === 'number') {
      return 1;
    } else if (typeof vb === 'number') {
      return -1;
    } else {
      const cmp = va.localeCompare(vb);
      if (cmp !== 0) return cmp;
    }
  }

  if (pa.pre.length === 0 && pb.pre.length === 0) return 0;
  const preLen = Math.max(pa.pre.length, pb.pre.length);
  for (let i = 0; i < preLen; i += 1) {
    const va = pa.pre[i];
    const vb = pb.pre[i];
    if (va === undefined) return -1;
    if (vb === undefined) return 1;
    if (typeof va === 'number' && typeof vb === 'number') {
      if (va !== vb) return va - vb;
    } else {
      const sa = String(va);
      const sb = String(vb);
      if (sa !== sb) return sa.localeCompare(sb);
    }
  }

  return 0;
}

export function bumpSemver(current: string, part: VersionBumpPart): string {
  const cleaned = current.trim().replace(/^v+/i, '');
  const numericMatches = cleaned.match(/\d+/g);
  let major = numericMatches && numericMatches[0] ? Number(numericMatches[0]) : 1;
  let minor = numericMatches && numericMatches[1] ? Number(numericMatches[1]) : 0;
  let patch = numericMatches && numericMatches[2] ? Number(numericMatches[2]) : 0;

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

/**
 * Generates a Date Build version formatted as YYYY.MM.DD.1 (Pacific calendar date),
 * or increments the trailing build number if the current version is already on today's date.
 */
export function bumpDateBuildVersion(current: string, now: Date = new Date()): string {
  const { year, month, day } = getPacificWallClockParts(now);
  const pad2 = (n: number) => String(n).padStart(2, '0');
  const todayPrefix = `${year}.${pad2(month)}.${pad2(day)}`;
  const cleaned = current.trim().replace(/^v+/i, '');

  const match = cleaned.match(/^(\d{4})\.(\d{1,2})\.(\d{1,2})(?:\.(\d+))?$/);
  if (match) {
    const curPrefix = `${match[1]}.${pad2(Number(match[2]))}.${pad2(Number(match[3]))}`;
    if (curPrefix === todayPrefix) {
      const currentBuild = match[4] ? Number(match[4]) : 1;
      return `${todayPrefix}.${Math.max(1, currentBuild) + 1}`;
    }
  }

  return `${todayPrefix}.1`;
}

export function loadLocalAppVersion(): string | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    return normalizeVersionString(window.localStorage.getItem(APP_VERSION_LOCAL_STORAGE_KEY));
  } catch {
    return null;
  }
}

export function saveLocalAppVersion(version: string | null): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    if (!version) {
      window.localStorage.removeItem(APP_VERSION_LOCAL_STORAGE_KEY);
      return;
    }
    const normalized = normalizeVersionString(version);
    if (normalized) {
      window.localStorage.setItem(APP_VERSION_LOCAL_STORAGE_KEY, normalized);
    }
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

export async function fetchStaticAppVersion(): Promise<VersionJsonPayload | null> {
  try {
    const baseUrl = import.meta.env.BASE_URL || '/';
    const url = `${baseUrl.replace(/\/+$/, '')}/version.json`;
    const res = await fetch(url, { cache: 'no-store' });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      version?: unknown;
      buildNumber?: unknown;
      updatedAt?: unknown;
      builtAt?: unknown;
    };
    const normalized =
      typeof data?.version === 'string' ? normalizeVersionString(data.version) : null;
    if (!normalized) return null;
    const rawBuildNum = Number(data.buildNumber);
    const buildNumber =
      Number.isFinite(rawBuildNum) && rawBuildNum > 0 ? Math.round(rawBuildNum) : undefined;
    const updatedAt =
      typeof data.updatedAt === 'string' && data.updatedAt.trim()
        ? data.updatedAt.trim()
        : undefined;
    const builtAt =
      typeof data.builtAt === 'string' && data.builtAt.trim() ? data.builtAt.trim() : undefined;
    return { version: normalized, buildNumber, updatedAt, builtAt };
  } catch {
    return null;
  }
}

/**
 * Resolves the active display version by comparing runtime version.json, the build-time
 * version, localStorage, and backend overrides numerically so newly pushed GitHub version
 * bumps always take precedence over older cached versions.
 */
export function resolveEffectiveAppVersion(
  contentOverrides?: Record<string, string>,
  remoteVersion?: VersionJsonPayload | null,
  localVersion?: string | null,
  sessionOverrideVersion?: string | null
): ResolvedAppVersion {
  const remoteNorm = normalizeVersionString(remoteVersion?.version);
  const buildNorm = normalizeVersionString(BUILD_APP_VERSION) ?? FALLBACK_APP_VERSION;

  const useRemoteSource = Boolean(remoteNorm && compareVersions(remoteNorm, buildNorm) > 0);
  const sourceVersion =
    remoteNorm && compareVersions(remoteNorm, buildNorm) >= 0 ? remoteNorm : buildNorm;

  const backendNorm = normalizeVersionString(contentOverrides?.[APP_VERSION_OVERRIDE_KEY]);
  const localNorm = normalizeVersionString(localVersion);

  let highest = sourceVersion;
  for (const candidate of [backendNorm, localNorm]) {
    if (candidate && compareVersions(candidate, highest) > 0) {
      highest = candidate;
    }
  }

  const sessionNorm = normalizeVersionString(sessionOverrideVersion);
  const version = sessionNorm ?? highest;
  const isCustom = version !== sourceVersion;

  const parsedBuildNum = Number(BUILD_APP_NUMBER.replace(/^#/, ''));
  const remoteBuildNum = remoteVersion?.buildNumber;
  const effectiveBuildNumber =
    remoteBuildNum &&
    (useRemoteSource || !Number.isFinite(parsedBuildNum) || remoteBuildNum > parsedBuildNum)
      ? `#${remoteBuildNum}`
      : BUILD_APP_NUMBER;

  const effectiveBuiltAt =
    useRemoteSource && remoteVersion?.builtAt ? remoteVersion.builtAt : BUILD_APP_BUILT_AT;

  return {
    version,
    updatedAt: remoteVersion?.updatedAt,
    buildId: BUILD_APP_ID,
    buildNumber: effectiveBuildNumber,
    builtAt: effectiveBuiltAt,
    commit: BUILD_APP_COMMIT,
    branch: BUILD_APP_BRANCH,
    environment: BUILD_APP_ENVIRONMENT,
    isCustom,
    sourceVersion,
    displayText: `v${version}`,
  };
}
