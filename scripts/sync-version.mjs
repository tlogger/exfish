import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

const pkgPath = path.join(rootDir, 'package.json');
const versionTsPath = path.join(rootDir, 'src', 'version.ts');
const gradlePath = path.join(rootDir, 'android', 'app', 'build.gradle');
const versionPropsPath = path.join(rootDir, 'android', 'app', 'version.properties');

const args = process.argv.slice(2);
const checkOnly = args.includes('--check');
const bumpCode = args.includes('--bump-code');
const setIdx = args.indexOf('--set');
const setValue = setIdx !== -1 ? args[setIdx + 1] : null;
const bumpArg = args.find((a) => a === '--bump' || a.startsWith('--bump='));
const bumpKind = bumpArg ? (bumpArg.includes('=') ? bumpArg.split('=')[1] : 'patch') : null;

const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
let rawVersion = String(pkg.version || '1.00.00').trim();

function parseSemver(v) {
  const m = String(v).trim().match(/^(\d+)\.(\d+)\.(\d+)/);
  if (!m) {
    throw new Error(`Invalid version format (expected a.bb.cc): ${v}`);
  }
  return { major: Number(m[1]), minor: Number(m[2]), patch: Number(m[3]) };
}

function formatSemver({ major, minor, patch }) {
  return `${major}.${String(minor).padStart(2, '0')}.${String(patch).padStart(2, '0')}`;
}

function writeIfChanged(filePath, nextContent) {
  const prevContent = fs.existsSync(filePath) ? fs.readFileSync(filePath, 'utf8') : null;
  if (prevContent === nextContent) return false;
  fs.writeFileSync(filePath, nextContent, 'utf8');
  return true;
}

// Read the highest known versionCode from version.properties and build.gradle so it never regresses
const hasGradle = fs.existsSync(gradlePath);
const gradlePrev = hasGradle ? fs.readFileSync(gradlePath, 'utf8') : '';
const gradleVcMatch = gradlePrev.match(/versionCode\s+(\d+)/);
const gradleVc = gradleVcMatch ? Number(gradleVcMatch[1]) : 0;

const hasVersionProps = fs.existsSync(versionPropsPath);
let propsVc = 0;
if (hasVersionProps) {
  const propsText = fs.readFileSync(versionPropsPath, 'utf8');
  const vcMatch = propsText.match(/VERSION_CODE\s*=\s*(\d+)/);
  if (vcMatch) propsVc = Number(vcMatch[1]);
}

let versionCode = Math.max(gradleVc, propsVc, 26);

if (setValue) {
  const parsed = parseSemver(setValue);
  rawVersion = formatSemver(parsed);
  if (bumpCode) {
    versionCode += 1;
  }
  pkg.version = rawVersion;
  writeIfChanged(pkgPath, JSON.stringify(pkg, null, 2) + '\n');
} else if (bumpKind) {
  let { major, minor, patch } = parseSemver(rawVersion);
  if (bumpKind === 'major') {
    major += 1;
    minor = 0;
    patch = 0;
  } else if (bumpKind === 'minor') {
    minor += 1;
    patch = 0;
  } else if (bumpKind === 'patch') {
    patch += 1;
    if (patch > 99) {
      patch = 0;
      minor += 1;
    }
    if (minor > 99) {
      minor = 0;
      major += 1;
    }
  } else {
    throw new Error(`Unknown bump kind: ${bumpKind} (use major, minor, or patch)`);
  }
  if (bumpCode) {
    versionCode += 1;
  }
  rawVersion = formatSemver({ major, minor, patch });
  pkg.version = rawVersion;
  writeIfChanged(pkgPath, JSON.stringify(pkg, null, 2) + '\n');
} else {
  if (bumpCode) {
    versionCode += 1;
  }
  rawVersion = formatSemver(parseSemver(rawVersion));
}

const now = new Date();
const kst = new Date(now.getTime() + 9 * 60 * 60 * 1000);
const yyyymmdd = kst.toISOString().slice(0, 10).replace(/-/g, '');
const fullVersion = `${rawVersion}-${yyyymmdd}`;

const versionTsPrev = fs.readFileSync(versionTsPath, 'utf8');
const currentTsMatch = versionTsPrev.match(/export const APP_VERSION = '([^']+)';/);
const currentTsVersion = currentTsMatch ? currentTsMatch[1] : '';

const currentGradleVnMatch = gradlePrev.match(/versionName\s+"([^"]+)"/);
const currentGradleVn = currentGradleVnMatch ? currentGradleVnMatch[1] : '';

if (checkOnly) {
  const pkgBase = formatSemver(parseSemver(pkg.version));
  const tsBase = currentTsVersion.split('-')[0];
  const gradleBase = currentGradleVn.split('-')[0];
  const errors = [];
  if (tsBase !== pkgBase) errors.push(`src/version.ts (${currentTsVersion}) != package.json (${pkgBase})`);
  if (hasGradle && gradleBase !== pkgBase) {
    errors.push(`android/app/build.gradle versionName (${currentGradleVn}) != package.json (${pkgBase})`);
  }
  if (hasGradle && hasVersionProps && propsVc !== gradleVc) {
    errors.push(`android/app/version.properties (${propsVc}) != build.gradle versionCode (${gradleVc})`);
  }
  if (errors.length > 0) {
    console.error('[version:check] Drift detected:\n  - ' + errors.join('\n  - '));
    process.exit(1);
  }
  console.log(`[version:check] OK — ${pkgBase} (versionCode: ${hasGradle ? gradleVc : 'skip-no-android'}, app: ${currentTsVersion})`);
  process.exit(0);
}

// Keep existing date suffix if base version matches and no explicit bump/set was requested
const effectiveFullVersion =
  !setValue && !bumpKind && currentTsVersion.startsWith(`${rawVersion}-`)
    ? currentTsVersion
    : fullVersion;

const updated = [];
if (hasGradle && writeIfChanged(versionPropsPath, `VERSION_CODE=${versionCode}\n`)) {
  updated.push('android/app/version.properties');
}

const nextVersionTs = versionTsPrev.replace(
  /export const APP_VERSION = '[^']+';/,
  `export const APP_VERSION = '${effectiveFullVersion}';`
);
if (writeIfChanged(versionTsPath, nextVersionTs)) {
  updated.push('src/version.ts');
}

if (hasGradle) {
  const nextGradle = gradlePrev
    .replace(/versionCode\s+\d+/, `versionCode ${versionCode}`)
    .replace(/versionName\s+"[^"]+"/, `versionName "${effectiveFullVersion}"`);
  if (writeIfChanged(gradlePath, nextGradle)) {
    updated.push('android/app/build.gradle');
  }
}

const status = updated.length > 0 ? `updated: ${updated.join(', ')}` : 'already in sync';
console.log(`[version:sync] ${effectiveFullVersion} (versionCode: ${hasGradle ? versionCode : 'skip-no-android'}) — ${status}`);
