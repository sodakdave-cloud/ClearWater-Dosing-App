import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

const versionJsonPath = path.resolve(rootDir, 'public', 'version.json');
const pkgPath = path.resolve(rootDir, 'package.json');
const appVersionTsPath = path.resolve(rootDir, 'src', 'utils', 'appVersion.ts');

function getTodayYmd() {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Los_Angeles',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const get = (type) => parts.find((p) => p.type === type)?.value || '01';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

function readCurrentVersion() {
  if (fs.existsSync(versionJsonPath)) {
    try {
      const data = JSON.parse(fs.readFileSync(versionJsonPath, 'utf8'));
      const raw = String(data.version || '').trim().replace(/^v/i, '');
      if (raw) return raw;
    } catch {
      // Fall back to package.json
    }
  }
  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
  const raw = String(pkg.version || '1.0.0').trim().replace(/^v/i, '');
  return raw && raw !== '0.0.0' ? raw : '1.0.0';
}

const mode = (process.argv[2] || 'patch').trim().toLowerCase();
const current = readCurrentVersion();
const todayYmd = getTodayYmd();

const match = current.match(/^(\d+)\.(\d+)\.(\d+)(?:-(\d+))?/);
let major = match ? Number(match[1]) : 1;
let minor = match ? Number(match[2]) : 0;
let patch = match ? Number(match[3]) : 0;
let nextVersion;

if (/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(mode)) {
  nextVersion = mode;
} else if (mode === 'major') {
  major += 1;
  minor = 0;
  patch = 0;
  nextVersion = `${major}.${minor}.${patch}`;
} else if (mode === 'minor') {
  minor += 1;
  patch = 0;
  nextVersion = `${major}.${minor}.${patch}`;
} else if (mode === 'patch') {
  patch += 1;
  nextVersion = `${major}.${minor}.${patch}`;
} else if (mode === 'date') {
  const [y, m, d] = todayYmd.split('-').map(Number);
  const baseDateVer = `${y}.${m}.${d}`;
  if (current === baseDateVer) {
    nextVersion = `${baseDateVer}-2`;
  } else if (current.startsWith(`${baseDateVer}-`)) {
    const prevRev = Number(current.slice(baseDateVer.length + 1));
    const nextRev = Number.isFinite(prevRev) && prevRev >= 1 ? prevRev + 1 : 2;
    nextVersion = `${baseDateVer}-${nextRev}`;
  } else {
    nextVersion = baseDateVer;
  }
} else {
  console.error('Usage: node scripts/bump-version.mjs [patch|minor|major|date|X.Y.Z]');
  process.exit(1);
}

function formatBuiltTimestamp(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Los_Angeles',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
    timeZoneName: 'short',
  }).formatToParts(date);
  const get = (type) => parts.find((p) => p.type === type)?.value || '';
  return `${get('month')} ${get('day')}, ${get('year')} at ${get('hour')}:${get('minute')} ${get('dayPeriod')} ${get('timeZoneName') || 'PT'}`;
}

function readCurrentBuildNumber() {
  if (fs.existsSync(versionJsonPath)) {
    try {
      const data = JSON.parse(fs.readFileSync(versionJsonPath, 'utf8'));
      const n = Number(data.buildNumber);
      if (Number.isFinite(n) && n >= 0) return Math.round(n);
    } catch {
      // Ignore parse errors
    }
  }
  return 0;
}

const nextBuildNumber = readCurrentBuildNumber() + 1;
const builtAt = formatBuiltTimestamp(new Date());

// 1. Update public/version.json
fs.mkdirSync(path.dirname(versionJsonPath), { recursive: true });
const versionPayload = {
  version: nextVersion,
  buildNumber: nextBuildNumber,
  updatedAt: todayYmd,
  builtAt,
};
fs.writeFileSync(versionJsonPath, `${JSON.stringify(versionPayload, null, 2)}\n`, 'utf8');

// 2. Sync package.json version
const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
pkg.version = nextVersion;
fs.writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`, 'utf8');

// 3. Sync embedded fallback version constant in src/utils/appVersion.ts
if (fs.existsSync(appVersionTsPath)) {
  const src = fs.readFileSync(appVersionTsPath, 'utf8');
  const updatedSrc = src.replace(
    /export const FALLBACK_APP_VERSION = '[^']*';/,
    `export const FALLBACK_APP_VERSION = '${nextVersion}';`
  );
  if (updatedSrc !== src) {
    fs.writeFileSync(appVersionTsPath, updatedSrc, 'utf8');
  }
}

console.log(
  `ClearWater Dosing version bumped: v${current} -> v${nextVersion} (Build #${nextBuildNumber}, ${builtAt})`
);

