import { describe, it, expect, beforeEach } from 'vitest';
import {
  clearTerrainFeatureCache,
  packTerrainCell,
  registerTerrainChunk,
  resolveTerrainFeatures,
  unpackTerrainCell,
} from './terrainFeatureStore';

describe('terrainFeatureStore (non-exposed 6-byte quantized bathymetry & substrate)', () => {
  beforeEach(() => {
    clearTerrainFeatureCache();
  });

  it('roundtrips packTerrainCell / unpackTerrainCell in exact 6-byte binary format', () => {
    const packed = packTerrainCell({
      depthM: 12.4,
      slopeDeg: 18,
      reefCue: 0.72,
      substrate: { rock: 0.6, sand: 0.25, mud: 0.15, mixed: 0.0 },
    });
    expect(packed).toBeInstanceOf(Uint8Array);
    expect(packed.byteLength).toBe(6);

    const unpacked = unpackTerrainCell(packed);
    expect(unpacked.depthM).toBeCloseTo(12.4, 1);
    expect(unpacked.slopeDeg).toBe(18);
    expect(unpacked.reefCue).toBeCloseTo(0.72, 1);
    const sum = unpacked.substrate.rock + unpacked.substrate.sand + unpacked.substrate.mud + unpacked.substrate.mixed;
    expect(sum).toBeCloseTo(1.0, 2);
    expect(unpacked.substrate.rock).toBeGreaterThan(unpacked.substrate.sand);
    expect(unpacked.substrate.sand).toBeGreaterThan(unpacked.substrate.mud);
  });

  it('clamps extreme depth and slope values safely into uint8/uint16 ranges', () => {
    const packed = packTerrainCell({
      depthM: 999,
      slopeDeg: 120,
      reefCue: 2.0,
      substrate: { rock: 1, sand: 0, mud: 0, mixed: 0 },
    });
    const unpacked = unpackTerrainCell(packed);
    expect(unpacked.depthM).toBeCloseTo(25.5, 1); // uint8 decimeters max 255 -> 25.5m
    expect(unpacked.slopeDeg).toBe(90);
    expect(unpacked.reefCue).toBeCloseTo(1.0, 2);
  });

  it('uses loaded chunk when available, normalizes substrate, falls back cleanly, and never exposes ENC URLs/images', () => {
    const cellKey = '35.00_129.00';
    registerTerrainChunk(cellKey, {
      minLat: 35.0,
      minLng: 129.0,
      stepDeg: 0.01,
      rows: 2,
      cols: 2,
      data: new Uint8Array([
        ...packTerrainCell({ depthM: 8.5, slopeDeg: 12, reefCue: 0.8, substrate: { rock: 0.7, sand: 0.2, mud: 0.1, mixed: 0 } }),
        ...packTerrainCell({ depthM: 6.2, slopeDeg: 5, reefCue: 0.2, substrate: { rock: 0.1, sand: 0.8, mud: 0.1, mixed: 0 } }),
        ...packTerrainCell({ depthM: 4.1, slopeDeg: 3, reefCue: 0.1, substrate: { rock: 0.1, sand: 0.2, mud: 0.7, mixed: 0 } }),
        ...packTerrainCell({ depthM: 10.0, slopeDeg: 15, reefCue: 0.9, substrate: { rock: 0.8, sand: 0.1, mud: 0.1, mixed: 0 } }),
      ]),
    });

    const hit = resolveTerrainFeatures(35.001, 129.001, { fallbackDepthM: 5, spotType: 'BEACH' });
    expect(hit.source).toBe('chunk');
    expect(hit.depthM).toBeCloseTo(8.5, 1);
    expect(hit.substrate.rock).toBeGreaterThan(0.6);
    const json = JSON.stringify(hit);
    expect(json).not.toMatch(/haeroad|enc|tile|http|png|jpeg/i);

    const miss = resolveTerrainFeatures(37.5, 126.5, { fallbackDepthM: 4.5, spotType: 'BEACH' });
    expect(miss.source).toBe('fallback');
    expect(miss.depthM).toBeCloseTo(4.5, 1);
    expect(miss.substrate.sand).toBeGreaterThan(miss.substrate.rock);
    const missSum = miss.substrate.rock + miss.substrate.sand + miss.substrate.mud + miss.substrate.mixed;
    expect(missSum).toBeCloseTo(1.0, 3);
  });
});
