/**
 * 비노출 내부 수심·저질 수치 청크 저장소 (6-byte quantized binary cell format)
 * - 원본 전자해도(ENC) 이미지/URL을 비관리자 클라이언트에 노출하지 않기 위해
 *   [depthDm, slopeDeg, reefCueU8, pRockU8, pSandU8, pMudU8] 6바이트 추상 수치만 취급합니다.
 */
import type { SpotType } from '../../types';

export interface SubstrateProbs {
  rock: number;
  sand: number;
  mud: number;
  mixed: number;
}

export interface TerrainCellFeatures {
  depthM: number; // 0..25.5m (0.1m resolution)
  slopeDeg: number; // 0..90 deg
  reefCue: number; // 0..1 (수중여/구조물 확률)
  substrate: SubstrateProbs;
}

export interface ResolvedTerrainFeatures extends TerrainCellFeatures {
  source: 'chunk' | 'fallback';
}

export interface TerrainChunk {
  minLat: number;
  minLng: number;
  stepDeg: number;
  rows: number;
  cols: number;
  data: Uint8Array; // length = rows * cols * 6
}

export interface TerrainManifestChunkEntry {
  key: string;
  region: string;
  minLat: number;
  minLng: number;
  maxLat: number;
  maxLng: number;
  bytes: number;
}

export interface TerrainManifest {
  version: string;
  cellBytes: number;
  chunkSizeDeg: number;
  stepDeg: number;
  rows: number;
  cols: number;
  chunks: TerrainManifestChunkEntry[];
}

export interface TerrainBounds {
  swLat: number;
  swLng: number;
  neLat: number;
  neLng: number;
}

export const TERRAIN_CELL_BYTES = 6;
export const TERRAIN_CHUNK_SIZE_DEG = 0.25;
const TERRAIN_MANIFEST_URL = '/terrain-features/manifest.json';

const chunkCache = new Map<string, TerrainChunk>();
let manifestCache: TerrainManifest | null = null;
const inFlightChunkFetches = new Map<string, Promise<TerrainChunk | null>>();

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function normalizeSubstrate(raw: { rock: number; sand: number; mud: number; mixed?: number }): SubstrateProbs {
  const r = Math.max(0, Number.isFinite(raw.rock) ? raw.rock : 0);
  const s = Math.max(0, Number.isFinite(raw.sand) ? raw.sand : 0);
  const m = Math.max(0, Number.isFinite(raw.mud) ? raw.mud : 0);
  const mx = Math.max(0, Number.isFinite(raw.mixed) ? (raw.mixed as number) : 0);
  const total = r + s + m + mx;
  if (total <= 1e-6) {
    return { rock: 0.25, sand: 0.25, mud: 0.25, mixed: 0.25 };
  }
  return {
    rock: r / total,
    sand: s / total,
    mud: m / total,
    mixed: mx / total,
  };
}

/**
 * 6바이트 양자화 직렬화: [depthDm, slopeDeg, reefCueU8, pRockU8, pSandU8, pMudU8]
 */
export function packTerrainCell(cell: TerrainCellFeatures): Uint8Array {
  const depthDm = Math.round(clamp(cell.depthM, 0, 25.5) * 10);
  const slopeDeg = Math.round(clamp(cell.slopeDeg, 0, 90));
  const reefCueU8 = Math.round(clamp(cell.reefCue, 0, 1) * 255);

  const norm = normalizeSubstrate(cell.substrate);
  const pRockU8 = Math.round(clamp(norm.rock, 0, 1) * 255);
  const pSandU8 = Math.round(clamp(norm.sand, 0, 1) * 255);
  const pMudU8 = Math.round(clamp(norm.mud, 0, 1) * 255);

  // Sum clamp to avoid exceeding 255 due to rounding
  let sum = pRockU8 + pSandU8 + pMudU8;
  let r = pRockU8;
  let s = pSandU8;
  let m = pMudU8;
  if (sum > 255) {
    const scale = 255 / sum;
    r = Math.floor(r * scale);
    s = Math.floor(s * scale);
    m = Math.floor(m * scale);
    sum = r + s + m;
  }
  void sum;

  return new Uint8Array([depthDm, slopeDeg, reefCueU8, r, s, m]);
}

/**
 * 6바이트 양자화 역직렬화 (Python ml/etl/extract_bathy_substrate.py 와 바이트 완전 일치)
 */
export function unpackTerrainCell(bytes: Uint8Array, offset = 0): TerrainCellFeatures {
  const depthM = Math.round((bytes[offset] ?? 0)) / 10;
  const slopeDeg = clamp(bytes[offset + 1] ?? 0, 0, 90);
  const reefCue = clamp((bytes[offset + 2] ?? 0) / 255, 0, 1);
  const r = clamp((bytes[offset + 3] ?? 0) / 255, 0, 1);
  const s = clamp((bytes[offset + 4] ?? 0) / 255, 0, 1);
  const m = clamp((bytes[offset + 5] ?? 0) / 255, 0, 1);
  const rem = Math.max(0, 1 - (r + s + m));
  const substrate = normalizeSubstrate({ rock: r, sand: s, mud: m, mixed: rem });

  return { depthM, slopeDeg, reefCue, substrate };
}

export function getTerrainChunkKey(lat: number, lng: number, sizeDeg = TERRAIN_CHUNK_SIZE_DEG): string {
  const latBase = Math.floor(lat / sizeDeg) * sizeDeg;
  const lngBase = Math.floor(lng / sizeDeg) * sizeDeg;
  return `${latBase.toFixed(2)}_${lngBase.toFixed(2)}`;
}

export function registerTerrainChunk(key: string, chunk: TerrainChunk): void {
  chunkCache.set(key, chunk);
}

export function clearTerrainFeatureCache(): void {
  chunkCache.clear();
  manifestCache = null;
  inFlightChunkFetches.clear();
}

export function parseTerrainChunkBinary(
  entry: TerrainManifestChunkEntry,
  buffer: ArrayBuffer,
  manifest: Pick<TerrainManifest, 'stepDeg' | 'rows' | 'cols' | 'cellBytes'>
): TerrainChunk {
  const expectedBytes = manifest.rows * manifest.cols * manifest.cellBytes;
  if (manifest.cellBytes !== TERRAIN_CELL_BYTES || buffer.byteLength !== expectedBytes) {
    throw new Error(
      `Invalid terrain chunk ${entry.key}: expected ${expectedBytes} bytes, got ${buffer.byteLength}`
    );
  }
  return {
    minLat: entry.minLat,
    minLng: entry.minLng,
    stepDeg: manifest.stepDeg,
    rows: manifest.rows,
    cols: manifest.cols,
    data: new Uint8Array(buffer),
  };
}

export async function fetchTerrainManifest(
  fetchFn: (url: string) => Promise<Response> = (url) => fetch(url)
): Promise<TerrainManifest | null> {
  if (manifestCache) return manifestCache;
  try {
    const res = await fetchFn(TERRAIN_MANIFEST_URL);
    if (!res.ok) return null;
    const data = (await res.json()) as TerrainManifest;
    if (!data || !Array.isArray(data.chunks) || data.cellBytes !== TERRAIN_CELL_BYTES) {
      return null;
    }
    manifestCache = data;
    return data;
  } catch {
    return null;
  }
}

function entryOverlapsBounds(e: TerrainManifestChunkEntry, b: TerrainBounds): boolean {
  return !(e.maxLat < b.swLat || e.minLat > b.neLat || e.maxLng < b.swLng || e.minLng > b.neLng);
}

export async function ensureTerrainChunksForBounds(
  bounds: TerrainBounds,
  fetchFn: (url: string) => Promise<Response> = (url) => fetch(url)
): Promise<number> {
  const manifest = await fetchTerrainManifest(fetchFn);
  if (!manifest) return 0;

  const targets = manifest.chunks.filter((e) => entryOverlapsBounds(e, bounds));
  if (targets.length === 0) return 0;

  let loaded = 0;
  await Promise.all(
    targets.map(async (entry) => {
      if (chunkCache.has(entry.key)) {
        loaded += 1;
        return;
      }
      let promise = inFlightChunkFetches.get(entry.key);
      if (!promise) {
        promise = (async () => {
          try {
            const res = await fetchFn(`/terrain-features/${entry.key}.bin`);
            if (!res.ok) return null;
            const buf = await res.arrayBuffer();
            const chunk = parseTerrainChunkBinary(entry, buf, manifest);
            chunkCache.set(entry.key, chunk);
            return chunk;
          } catch {
            return null;
          } finally {
            inFlightChunkFetches.delete(entry.key);
          }
        })();
        inFlightChunkFetches.set(entry.key, promise);
      }
      const res = await promise;
      if (res) loaded += 1;
    })
  );

  return loaded;
}

export function getRegisteredTerrainChunksForBounds(
  bounds: TerrainBounds
): Array<{ key: string; chunk: TerrainChunk }> {
  const out: Array<{ key: string; chunk: TerrainChunk }> = [];
  for (const [key, chunk] of chunkCache.entries()) {
    const maxLat = chunk.minLat + chunk.rows * chunk.stepDeg;
    const maxLng = chunk.minLng + chunk.cols * chunk.stepDeg;
    if (!(maxLat < bounds.swLat || chunk.minLat > bounds.neLat || maxLng < bounds.swLng || chunk.minLng > bounds.neLng)) {
      out.push({ key, chunk });
    }
  }
  return out;
}

function fallbackSubstrateForSpotType(spotType?: SpotType): {
  slopeDeg: number;
  reefCue: number;
  substrate: SubstrateProbs;
} {
  switch (spotType) {
    case 'ROCK':
      return { slopeDeg: 18, reefCue: 0.78, substrate: { rock: 0.72, sand: 0.14, mud: 0.04, mixed: 0.1 } };
    case 'BREAKWATER':
    case 'SEAWALL':
      return { slopeDeg: 15, reefCue: 0.68, substrate: { rock: 0.6, sand: 0.18, mud: 0.07, mixed: 0.15 } };
    case 'BEACH':
      return { slopeDeg: 4, reefCue: 0.1, substrate: { rock: 0.08, sand: 0.78, mud: 0.06, mixed: 0.08 } };
    case 'PIER':
      return { slopeDeg: 6, reefCue: 0.25, substrate: { rock: 0.15, sand: 0.25, mud: 0.45, mixed: 0.15 } };
    default:
      return { slopeDeg: 9, reefCue: 0.35, substrate: { rock: 0.28, sand: 0.32, mud: 0.2, mixed: 0.2 } };
  }
}

/**
 * 좌표의 비노출 내부 지형 수치 조회 (청크 히트 시 바이너리 언팩, 미수록 시 KHOA 수심·지형 폴백)
 */
export function resolveTerrainFeatures(
  lat: number,
  lng: number,
  fallbackOptions?: { fallbackDepthM?: number; spotType?: SpotType }
): ResolvedTerrainFeatures {
  const key = getTerrainChunkKey(lat, lng);
  const chunk = chunkCache.get(key);
  if (chunk && chunk.stepDeg > 0 && chunk.rows > 0 && chunk.cols > 0) {
    const row = Math.floor((lat - chunk.minLat) / chunk.stepDeg);
    const col = Math.floor((lng - chunk.minLng) / chunk.stepDeg);
    if (row >= 0 && row < chunk.rows && col >= 0 && col < chunk.cols) {
      const offset = (row * chunk.cols + col) * TERRAIN_CELL_BYTES;
      if (offset + TERRAIN_CELL_BYTES <= chunk.data.byteLength) {
        return {
          ...unpackTerrainCell(chunk.data, offset),
          source: 'chunk',
        };
      }
    }
  }

  const fb = fallbackSubstrateForSpotType(fallbackOptions?.spotType);
  const depthM =
    typeof fallbackOptions?.fallbackDepthM === 'number' && Number.isFinite(fallbackOptions.fallbackDepthM)
      ? clamp(fallbackOptions.fallbackDepthM, 0.5, 25.5)
      : fallbackOptions?.spotType === 'BEACH'
      ? 2.5
      : fallbackOptions?.spotType === 'BREAKWATER'
      ? 7.0
      : 5.0;

  return {
    depthM: Math.round(depthM * 10) / 10,
    slopeDeg: fb.slopeDeg,
    reefCue: fb.reefCue,
    substrate: normalizeSubstrate(fb.substrate),
    source: 'fallback',
  };
}
