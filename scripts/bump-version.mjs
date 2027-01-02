import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const pkgPath = path.resolve(__dirname, '..', 'package.json');

const mode = (process.argv[2] || 'patch').trim().toLowerCase();
const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
const current = String(pkg.version || '1.0.0').replace(/^v/i, '');
const match = current.match(/^(\d+)\.(\d+)\.(\d+)/);

let major = match ? Number(match[1]) : 1;
let minor = match ? Number(match[2]) : 0;
let patch = match ? Number(match[3]) : 0;

if (/^\d+\.\d+\.\d+$/.test(mode)) {
  [major, minor, patch] = mode.split('.').map(Number);
} else if (mode === 'major') {
  major += 1;
  minor = 0;
  patch = 0;
} else if (mode === 'minor') {
  minor += 1;
  patch = 0;
} else if (mode === 'patch') {
  patch += 1;
} else {
  console.error('Usage: node scripts/bump-version.mjs [patch|minor|major|X.Y.Z]');
  process.exit(1);
}

const nextVersion = `${major}.${minor}.${patch}`;
pkg.version = nextVersion;
fs.writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`, 'utf8');
console.log(`ClearWater Dosing version bumped: v${current} -> v${nextVersion}`);
