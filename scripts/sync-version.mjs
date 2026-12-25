import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

const pkgPath = path.join(rootDir, 'package.json');
const versionTsPath = path.join(rootDir, 'src', 'version.ts');
const gradlePath = path.join(rootDir, 'android', 'app', 'build.gradle');
const versionPropsPath = path.join(rootDir, 'android', 'app', 'version.properties');

const shouldBump = process.argv.includes('--bump');

const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
let rawVersion = String(pkg.version || '1.0.0').trim();
const match = rawVersion.match(/^(\d+)\.(\d+)\.(\d+)/);
if (!match) {
  throw new Error(`Invalid semver version in package.json: ${rawVersion}`);
}

let major = Number(match[1]);
let minor = Number(match[2]);
let patch = Number(match[3]);

// Read sequential VERSION_CODE from android/app/version.properties
let versionCode = 24;
if (fs.existsSync(versionPropsPath)) {
  const propsText = fs.readFileSync(versionPropsPath, 'utf8');
  const vcMatch = propsText.match(/VERSION_CODE\s*=\s*(\d+)/);
  if (vcMatch) {
    versionCode = Number(vcMatch[1]);
  }
}

if (shouldBump) {
  versionCode += 1;
  patch += 1;
  rawVersion = `${major}.${String(minor).padStart(2, '0')}.${String(patch).padStart(2, '0')}`;
  pkg.version = rawVersion;
  fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + '\n', 'utf8');
}

fs.writeFileSync(versionPropsPath, `VERSION_CODE=${versionCode}\n`, 'utf8');

const now = new Date();
const kst = new Date(now.getTime() + 9 * 60 * 60 * 1000);
const yyyymmdd = kst.toISOString().slice(0, 10).replace(/-/g, '');
const fullVersion = `${rawVersion}-${yyyymmdd}`;

// 1. Sync src/version.ts
const versionTs = fs.readFileSync(versionTsPath, 'utf8');
const nextVersionTs = versionTs.replace(
  /export const APP_VERSION = '[^']+';/,
  `export const APP_VERSION = '${fullVersion}';`
);
fs.writeFileSync(versionTsPath, nextVersionTs, 'utf8');

// 2. Sync android/app/build.gradle
const gradle = fs.readFileSync(gradlePath, 'utf8');
const nextGradle = gradle
  .replace(/versionCode\s+\d+/, `versionCode ${versionCode}`)
  .replace(/versionName\s+"[^"]+"/, `versionName "${fullVersion}"`);
fs.writeFileSync(gradlePath, nextGradle, 'utf8');

console.log(`[version:sync] Synced version -> ${fullVersion} (versionCode: ${versionCode})`);
