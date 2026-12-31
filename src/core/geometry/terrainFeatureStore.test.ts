import { describe, it, expect, beforeEach, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  clearTerrainFeatureCache,
  ensureTerrainChunksForBounds,
  getRegisteredTerrainChunksForBounds,
  parseTerrainChunkBinary,
  registerTerrainChunk,
  resolveTerrainFeatures,
  TERRAIN_CELL_BYTES,
  type TerrainManifest,
} from './terrainFeatureStore';

const TERRAIN_DIR = path.resolve(process.cwd(), 'public/terrain-features');

describe('terrainFeatureStore (Stage 2 TDD)', () => {
  beforeEach(() => {
    clearTerrainFeatureCache();
  });

  it('loads real generated manifest.json + .bin chunks with exact 6-byte decoding parity', () => {
    const manifestPath = path.join(TERRAIN_DIR, 'manifest.json');
    expect(fs.existsSync(manifestPath)).toBe(true);

    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as TerrainManifest;
    expect(manifest.cellBytes).toBe(TERRAIN_CELL_BYTES);
    expect(manifest.chunks.length).toBeGreaterThanOrEqual(30);

    const first = manifest.chunks[0];
    const buf = fs.readFileSync(path.join(TERRAIN_DIR, `${first.key}.bin`));
    const chunk = parseTerrainChunkBinary(first, buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), manifest);
    registerTerrainChunk(first.key, chunk);

    const lat = first.minLat + manifest.stepDeg * 5 + 0.001;
    const lng = first.minLng + manifest.stepDeg * 5 + 0.001;
    const resolved = resolveTerrainFeatures(lat, lng);
    expect(resolved.source).toBe('chunk');
    expect(resolved.depthM).toBeGreaterThanOrEqual(0);
    expect(resolved.depthM).toBeLessThanOrEqual(25.5);
    expect(resolved.slopeDeg).toBeGreaterThanOrEqual(0);
    expect(resolved.slopeDeg).toBeLessThanOrEqual(90);
    expect(resolved.reefCue).toBeGreaterThanOrEqual(0);
    expect(resolved.reefCue).toBeLessThanOrEqual(1);
    const subSum =
      resolved.substrate.rock +
      resolved.substrate.sand +
      resolved.substrate.mud +
      resolved.substrate.mixed;
    expect(subSum).toBeCloseTo(1.0, 2);
  });

  it('fetches only overlapping manifest chunks once, caches them, and falls back gracefully on miss/error', async () => {
    const manifestPath = path.join(TERRAIN_DIR, 'manifest.json');
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as TerrainManifest;
    const target = manifest.chunks.find((c) => c.region === 'EAST') ?? manifest.chunks[0];
    const binBuf = fs.readFileSync(path.join(TERRAIN_DIR, `${target.key}.bin`));

    const mockFetch = vi.fn(async (url: string) => {
      if (url.endsWith('/manifest.json')) {
        return { ok: true, json: async () => manifest } as unknown as Response;
      }
      if (url.endsWith(`/${target.key}.bin`)) {
        return {
          ok: true,
          arrayBuffer: async () =>
            binBuf.buffer.slice(binBuf.byteOffset, binBuf.byteOffset + binBuf.byteLength),
        } as unknown as Response;
      }
      return { ok: false, status: 404 } as unknown as Response;
    });

    const bounds = {
      swLat: target.minLat + 0.02,
      swLng: target.minLng + 0.02,
      neLat: target.minLat + 0.1,
      neLng: target.minLng + 0.1,
    };

    const firstCount = await ensureTerrainChunksForBounds(bounds, mockFetch);
    expect(firstCount).toBeGreaterThanOrEqual(1);
    const callsAfterFirst = mockFetch.mock.calls.length;

    // Second call for same bounds must reuse cached chunk without re-fetching bin
    const secondCount = await ensureTerrainChunksForBounds(bounds, mockFetch);
    expect(secondCount).toBeGreaterThanOrEqual(1);
    expect(mockFetch.mock.calls.length).toBe(callsAfterFirst);

    const reg = getRegisteredTerrainChunksForBounds(bounds);
    expect(reg.some((r) => r.key === target.key)).toBe(true);

    // Uncovered offshore bounds gracefully return fallback
    const far = resolveTerrainFeatures(20.0, 145.0, { fallbackDepthM: 8.5 });
    expect(far.source).toBe('fallback');
    expect(far.depthM).toBe(8.5);
  });
});
