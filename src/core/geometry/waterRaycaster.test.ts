import { describe, it, expect } from 'vitest';
import { computeAutoCastingArc, type WaterFeatureLike } from './waterRaycaster';

function makeBoxPolygon(minLng: number, minLat: number, maxLng: number, maxLat: number, cls = 'ocean'): WaterFeatureLike {
  return {
    properties: { class: cls },
    geometry: {
      type: 'Polygon',
      coordinates: [[
        [minLng, minLat],
        [maxLng, minLat],
        [maxLng, maxLat],
        [minLng, maxLat],
        [minLng, minLat],
      ]],
    },
  };
}

describe('waterRaycaster computeAutoCastingArc', () => {
  const lat = 35.6167;
  const lng = 139.8396;

  it('detects open ocean sector to the south and upwind land shelter (風裏) from north wind', () => {
    // Water lies strictly south of lat (straight east-west coastline)
    const southOcean = makeBoxPolygon(lng - 0.05, lat - 0.05, lng + 0.05, lat - 0.0001);
    const mockMap = {
      getZoom: () => 15,
      querySourceFeatures: () => [southOcean],
    };

    // North wind (0°) blows from land (north) toward ocean (south) -> sheltered
    const res = computeAutoCastingArc(mockMap, lat, lng, { windDirDeg: 0 });
    expect(res.source).toBe('vector_raycast');
    expect(res.primary.centerDeg).toBeGreaterThanOrEqual(150);
    expect(res.primary.centerDeg).toBeLessThanOrEqual(210);
    expect(res.isWindShelteredByLand).toBe(true);
  });

  it('returns both primary and secondary sectors (Flip Side) for a narrow breakwater with water on two opposite sides', () => {
    // Water to the East (lng + 0.00015 .. +0.01) AND Water to the West (lng - 0.01 .. -0.00015)
    const eastWater = makeBoxPolygon(lng + 0.00015, lat - 0.01, lng + 0.01, lat + 0.01);
    const westWater = makeBoxPolygon(lng - 0.01, lat - 0.01, lng - 0.00015, lat + 0.01);
    const mockMap = {
      getZoom: () => 16,
      querySourceFeatures: () => [eastWater, westWater],
    };

    const res = computeAutoCastingArc(mockMap, lat, lng);
    expect(res.source).toBe('vector_raycast');
    expect(res.secondary).toBeDefined();
  });

  it('uses 3-tier fallback (seed -> wind -> default) when raster fallback or low zoom', () => {
    const seedRes = computeAutoCastingArc(null, lat, lng, {
      isRasterFallback: true,
      seedArc: { startDeg: 100, endDeg: 220 },
    });
    expect(seedRes.source).toBe('fallback_seed');
    expect(seedRes.primary.startDeg).toBe(100);
    expect(seedRes.primary.endDeg).toBe(220);

    const windRes = computeAutoCastingArc(null, lat, lng, {
      zoom: 10,
      windDirDeg: 0, // north wind -> downwind south (180° ± 60°)
    });
    expect(windRes.source).toBe('fallback_wind');
    expect(windRes.primary.centerDeg).toBe(180);

    const defRes = computeAutoCastingArc(null, lat, lng, { zoom: 10 });
    expect(defRes.source).toBe('fallback_default');
  });
});
