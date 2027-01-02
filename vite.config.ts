import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import {execSync} from 'child_process';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';

interface VersionFileData {
  version?: string;
  buildNumber?: number;
  updatedAt?: string;
  builtAt?: string;
}

function readVersionJson(): VersionFileData {
  try {
    const versionJsonPath = path.resolve(__dirname, 'public', 'version.json');
    if (fs.existsSync(versionJsonPath)) {
      return JSON.parse(fs.readFileSync(versionJsonPath, 'utf8')) as VersionFileData;
    }
  } catch {
    // Ignore read errors
  }
  return {};
}

function readAppVersion(versionData: VersionFileData): string {
  const fromJson = String(versionData.version || '').trim().replace(/^v/i, '');
  if (fromJson && fromJson !== '0.0.0') return fromJson;
  try {
    const pkgPath = path.resolve(__dirname, 'package.json');
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8')) as {version?: string};
    const raw = String(pkg.version || '').trim().replace(/^v/i, '');
    return raw && raw !== '0.0.0' ? raw : '1.0.0';
  } catch {
    return '1.0.0';
  }
}

function runGit(args: string): string | null {
  try {
    const out = execSync(`git ${args}`, {
      cwd: __dirname,
      stdio: ['ignore', 'pipe', 'ignore'],
      encoding: 'utf8',
    }).trim();
    return out || null;
  } catch {
    return null;
  }
}

function resolveBuildNumber(versionData: VersionFileData): string {
  const envRun = process.env.GITHUB_RUN_NUMBER || process.env.BUILD_NUMBER;
  if (envRun && /^\d+$/.test(envRun.trim())) {
    return `#${Number(envRun.trim())}`;
  }
  if (
    typeof versionData.buildNumber === 'number' &&
    Number.isFinite(versionData.buildNumber) &&
    versionData.buildNumber > 0
  ) {
    return `#${Math.round(versionData.buildNumber)}`;
  }
  const gitCount = runGit('rev-list --count HEAD');
  if (gitCount && /^\d+$/.test(gitCount)) {
    return `#${Number(gitCount)}`;
  }
  return '#1';
}

function formatBuiltTimestamp(date: Date): string {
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
  const get = (type: string) => parts.find((p) => p.type === type)?.value || '';
  const month = get('month');
  const day = get('day');
  const year = get('year');
  const hour = get('hour');
  const minute = get('minute');
  const dayPeriod = get('dayPeriod');
  const tz = get('timeZoneName') || 'PT';
  return `${month} ${day}, ${year} at ${hour}:${minute} ${dayPeriod} ${tz}`;
}

function generateBuildId(date: Date): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Los_Angeles',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)?.value || '00';
  return `${get('year')}${get('month')}${get('day')}.${get('hour')}${get('minute')}`;
}

function resolveCommit(): string {
  const envSha = (process.env.GITHUB_SHA || process.env.COMMIT_SHA || '').trim();
  if (envSha) {
    return envSha.slice(0, 7);
  }
  const gitSha = runGit('rev-parse --short HEAD');
  if (!gitSha) {
    return 'Local / Uncommitted';
  }
  const dirty = runGit('status --porcelain');
  return dirty ? `${gitSha} (Local / Uncommitted)` : gitSha;
}

function resolveBranch(): string {
  const envBranch = (
    process.env.GITHUB_REF_NAME ||
    process.env.BRANCH ||
    process.env.VERCEL_GIT_COMMIT_REF ||
    ''
  ).trim();
  if (envBranch) {
    return envBranch;
  }
  const gitBranch = runGit('rev-parse --abbrev-ref HEAD');
  if (gitBranch && gitBranch !== 'HEAD') {
    return gitBranch;
  }
  return 'main';
}

export default defineConfig(({command, mode}) => {
  const now = new Date();
  const versionData = readVersionJson();
  const appVersion = readAppVersion(versionData);
  const appBuildId = generateBuildId(now);
  const appBuildNumber = resolveBuildNumber(versionData);
  const appBuiltAt = formatBuiltTimestamp(now);
  const appCommit = resolveCommit();
  const appBranch = resolveBranch();
  const appEnvironment =
    (process.env.APP_ENV || process.env.VITE_APP_ENV || '').trim() ||
    (command === 'build' || mode === 'production' || process.env.NODE_ENV === 'production'
      ? 'production'
      : 'development');

  return {
    base: command === 'build' ? '/ClearWater-Dosing-App/' : '/',
    define: {
      __APP_VERSION__: JSON.stringify(appVersion),
      __APP_BUILD_ID__: JSON.stringify(appBuildId),
      __APP_BUILD_NUMBER__: JSON.stringify(appBuildNumber),
      __APP_BUILT_AT__: JSON.stringify(appBuiltAt),
      __APP_COMMIT__: JSON.stringify(appCommit),
      __APP_BRANCH__: JSON.stringify(appBranch),
      __APP_ENVIRONMENT__: JSON.stringify(appEnvironment),
    },
    plugins: [
      react(),
      tailwindcss(),
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
    ],
    optimizeDeps: {
      include: ['react', 'react-dom', 'react-dom/client', 'lucide-react'],
    },
    resolve: {
      dedupe: ['react', 'react-dom'],
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      hmr: false,
      ws: false,
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
