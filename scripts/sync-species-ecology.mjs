import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const YAML_PATH = path.join(ROOT, 'ml', 'data', 'species_literature_kr.yaml');
const OUT_PATH = path.join(ROOT, 'src', 'core', 'ecology', 'speciesEcologyVectors.ts');
const JP_YAML_PATH = path.join(ROOT, 'ml', 'data', 'species_literature_jp.yaml');
const JP_OUT_PATH = path.join(ROOT, 'src', 'core', 'ecology', 'speciesEcologyVectorsJp.ts');
const JP_DB_PATH = path.join(ROOT, 'src', 'data', 'jpSpeciesDatabase.ts');

const SCALAR_KEYS = [
  'harborTolerance',
  'exchangeSensitivity',
  'turbidityPref',
  'salinitySensitivity',
  'pressureDeltaPref',
  'thermalShockSensitivity',
];

const REGIONS = ['WEST', 'SOUTH', 'EAST', 'JEJU'];
const JP_REGIONS = ['JP_NORTH', 'JP_CENTRAL', 'JP_WEST', 'JP_OKINAWA'];
const METHODS = ['LURE', 'SURF', 'FLOAT'];

function parseInlineObject(raw) {
  const inner = raw.trim().replace(/^\{/, '').replace(/\}$/, '');
  const out = {};
  for (const part of inner.split(',')) {
    const idx = part.indexOf(':');
    if (idx < 0) continue;
    const k = part.slice(0, idx).trim();
    const v = Number(part.slice(idx + 1).trim());
    if (!Number.isFinite(v)) throw new Error(`Invalid number in inline object: ${part}`);
    out[k] = v;
  }
  return out;
}

function parseNumberArray(raw) {
  const inner = raw.trim().replace(/^\[/, '').replace(/\]$/, '');
  const arr = inner.split(',').map((s) => Number(s.trim()));
  if (arr.some((v) => !Number.isFinite(v))) {
    throw new Error(`Invalid number array: ${raw}`);
  }
  return arr;
}

function parseSpeciesLiteratureYaml(text) {
  const lines = text.split(/\r?\n/);
  const species = {};
  let inSpecies = false;
  let currentName = null;
  let inPrior = false;

  for (let i = 0; i < lines.length; i++) {
    const rawLine = lines[i];
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;

    if (trimmed === 'species:') {
      inSpecies = true;
      continue;
    }
    if (!inSpecies) continue;

    const indent = rawLine.search(/\S/);
    if (indent === 2) {
      const m = trimmed.match(/^"?([^":]+)"?:\s*$/);
      if (!m) throw new Error(`Line ${i + 1}: invalid species header: ${rawLine}`);
      currentName = m[1];
      species[currentName] = { name: currentName, regionMonthPrior: {} };
      inPrior = false;
      continue;
    }

    if (!currentName) throw new Error(`Line ${i + 1}: unexpected property before species header`);
    const entry = species[currentName];

    if (indent === 4) {
      inPrior = false;
      const idx = trimmed.indexOf(':');
      if (idx < 0) throw new Error(`Line ${i + 1}: invalid property line: ${rawLine}`);
      const key = trimmed.slice(0, idx).trim();
      const val = trimmed.slice(idx + 1).trim();

      if (key === 'regionMonthPrior') {
        inPrior = true;
      } else if (key === 'lureBaitAffinity') {
        entry.lureBaitAffinity = parseInlineObject(val);
      } else if (SCALAR_KEYS.includes(key)) {
        const num = Number(val);
        if (!Number.isFinite(num)) throw new Error(`Line ${i + 1}: invalid number for ${key}`);
        entry[key] = num;
      } else {
        throw new Error(`Line ${i + 1}: unknown species key "${key}"`);
      }
      continue;
    }

    if (indent === 6 && inPrior) {
      const idx = trimmed.indexOf(':');
      if (idx < 0) throw new Error(`Line ${i + 1}: invalid regionMonthPrior line: ${rawLine}`);
      const region = trimmed.slice(0, idx).trim();
      const arr = parseNumberArray(trimmed.slice(idx + 1));
      entry.regionMonthPrior[region] = arr;
      continue;
    }

    throw new Error(`Line ${i + 1}: unexpected indentation (${indent}): ${rawLine}`);
  }

  return species;
}

function validateSpecies(species, regions = REGIONS) {
  const names = Object.keys(species);
  if (names.length === 0) throw new Error('No species parsed from YAML');

  for (const name of names) {
    const s = species[name];
    for (const k of ['harborTolerance', 'salinitySensitivity', 'thermalShockSensitivity']) {
      if (typeof s[k] !== 'number' || s[k] < 0 || s[k] > 1) {
        throw new Error(`${name}.${k} out of [0,1]: ${s[k]}`);
      }
    }
    for (const k of ['exchangeSensitivity', 'turbidityPref', 'pressureDeltaPref']) {
      if (typeof s[k] !== 'number' || s[k] < -1 || s[k] > 1) {
        throw new Error(`${name}.${k} out of [-1,1]: ${s[k]}`);
      }
    }
    for (const m of METHODS) {
      const v = s.lureBaitAffinity?.[m];
      if (typeof v !== 'number' || v < 0 || v > 1) {
        throw new Error(`${name}.lureBaitAffinity.${m} out of [0,1]: ${v}`);
      }
    }
    for (const r of regions) {
      const arr = s.regionMonthPrior?.[r];
      if (!Array.isArray(arr) || arr.length !== 12) {
        throw new Error(`${name}.regionMonthPrior.${r} must have length 12`);
      }
      for (const p of arr) {
        if (p < 0 || p > 1) throw new Error(`${name}.regionMonthPrior.${r} out of [0,1]: ${p}`);
      }
    }
  }
}

function extractJpCanonicalIds() {
  const src = fs.readFileSync(JP_DB_PATH, 'utf8');
  const ids = [];
  const re = /canonicalId:\s*'([^']+)'/g;
  let m;
  while ((m = re.exec(src)) !== null) {
    ids.push(m[1]);
  }
  return ids;
}

function main() {
  const yamlText = fs.readFileSync(YAML_PATH, 'utf8');
  const species = parseSpeciesLiteratureYaml(yamlText);
  validateSpecies(species, REGIONS);

  const code = `/**
 * AUTO-GENERATED by scripts/sync-species-ecology.mjs
 * Source of Truth: ml/data/species_literature_kr.yaml
 * Do NOT edit this file directly.
 */
import type { CoastRegion } from '../../utils/speciesDatabase';
import type { FishingMethod } from '../../types';

export interface SpeciesEcologyVector {
  name: string;
  harborTolerance: number; // [0, 1] 내항 적응도
  exchangeSensitivity: number; // [-1, 1] +1 강한 물길 선호, -1 완류/내만 선호
  turbidityPref: number; // [-1, 1] +1 탁수 선호, -1 청수(시각사냥) 선호
  salinitySensitivity: number; // [0, 1] 저염분/담수유입 민감도
  pressureDeltaPref: number; // [-1, 1] -1 기압 하강 시 활성, +1 안정/고기압 선호
  thermalShockSensitivity: number; // [0, 1] 동해 여름 냉수대 열충격 민감도
  lureBaitAffinity: Record<FishingMethod, number>; // [0, 1]
  regionMonthPrior: Record<CoastRegion, number[]>; // 12개월 [Jan..Dec] 출현 확률 가중치 [0, 1]
}

export const SPECIES_ECOLOGY_VECTORS: Record<string, SpeciesEcologyVector> = ${JSON.stringify(species, null, 2)};

export function getSpeciesEcologyVector(name: string): SpeciesEcologyVector | undefined {
  return SPECIES_ECOLOGY_VECTORS[name];
}

export function getRegionMonthPresence(
  name: string,
  region: CoastRegion,
  month: number
): number {
  const vec = SPECIES_ECOLOGY_VECTORS[name];
  if (!vec) return 0;
  const idx = ((Math.round(month) - 1) % 12 + 12) % 12;
  return vec.regionMonthPrior[region]?.[idx] ?? 0;
}
`;

  fs.writeFileSync(OUT_PATH, code, 'utf8');
  console.log(`Synced ${Object.keys(species).length} KR species vectors -> ${path.relative(ROOT, OUT_PATH)}`);

  // JP strictly isolated namespace (25 species × 4 JP ecoregions)
  if (fs.existsSync(JP_YAML_PATH)) {
    const jpText = fs.readFileSync(JP_YAML_PATH, 'utf8');
    const jpSpecies = parseSpeciesLiteratureYaml(jpText);
    validateSpecies(jpSpecies, JP_REGIONS);

    const dbIds = extractJpCanonicalIds();
    const yamlIds = Object.keys(jpSpecies);
    const missing = dbIds.filter((id) => !yamlIds.includes(id));
    const extra = yamlIds.filter((id) => !dbIds.includes(id));
    if (missing.length > 0 || extra.length > 0) {
      throw new Error(
        `JP literature YAML mismatch vs jpSpeciesDatabase.ts (missing: [${missing.join(',')}], extra: [${extra.join(',')}])`
      );
    }

    const jpCode = `/**
 * AUTO-GENERATED by scripts/sync-species-ecology.mjs
 * Source of Truth: ml/data/species_literature_jp.yaml
 * STRICTLY ISOLATED from KR (speciesEcologyVectors.ts). Do NOT edit directly.
 */
import type { JpEcoregion } from '../../data/jpSpeciesDatabase';
import type { FishingMethod } from '../../types';

export interface JpSpeciesEcologyVector {
  name: string; // JP canonicalId (e.g. 'lateolabrax_japonicus')
  harborTolerance: number; // [0, 1]
  exchangeSensitivity: number; // [-1, 1]
  turbidityPref: number; // [-1, 1]
  salinitySensitivity: number; // [0, 1]
  pressureDeltaPref: number; // [-1, 1]
  thermalShockSensitivity: number; // [0, 1]
  lureBaitAffinity: Record<FishingMethod, number>; // [0, 1]
  regionMonthPrior: Record<JpEcoregion, number[]>; // 12 months [Jan..Dec] in [0, 1]
}

export const JP_SPECIES_ECOLOGY_VECTORS: Record<string, JpSpeciesEcologyVector> = ${JSON.stringify(jpSpecies, null, 2)};

export function getJpSpeciesEcologyVector(canonicalId: string): JpSpeciesEcologyVector | undefined {
  return JP_SPECIES_ECOLOGY_VECTORS[canonicalId];
}

export function getJpRegionMonthPresence(
  canonicalId: string,
  region: JpEcoregion,
  month: number
): number {
  const vec = JP_SPECIES_ECOLOGY_VECTORS[canonicalId];
  if (!vec) return 0;
  const idx = ((Math.round(month) - 1) % 12 + 12) % 12;
  return vec.regionMonthPrior[region]?.[idx] ?? 0;
}
`;
    fs.writeFileSync(JP_OUT_PATH, jpCode, 'utf8');
    console.log(`Synced ${yamlIds.length} JP species vectors -> ${path.relative(ROOT, JP_OUT_PATH)}`);
  }
}

main();
