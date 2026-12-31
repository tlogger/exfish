import { describe, it, expect } from 'vitest';
import type { WaterFeatureLike } from './waterRaycaster';
import type { ProhibitedZoneFeature } from '../../types/prohibitedZone';
import {
  buildNearshoreCoastalRibbon,
  computeDynamicHydroFeatures,
  computeHydroExchangeStatic,
  detectOsmRiverMouths,
  evaluateFreshwaterPlume,
} from './coastlineHydroEngine';

function boxPoly(minLng: number, minLat: number, maxLng: number, maxLat: number, cls = 'ocean'): WaterFeatureLike {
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

function offsetDeg(lat: number, dNorthM: number, dEastM: number): { dLat: number; dLng: number } {
  return {
    dLat: dNorthM / 111320,
    dLng: dEastM / (111320 * Math.cos((lat * Math.PI) / 180)),
  };
}

describe('coastlineHydroEngine (200m ribbon, hydro-exchange, river mouths, plume, prohibited mask)', () => {
  const baseLat = 35.1;
  const baseLng = 129.0;

  it('clamps nearshore ribbon strictly to maxReachM (200m default & 100m variable) and omits walk_access_score', () => {
    const ocean = boxPoly(baseLng - 0.02, baseLat - 0.02, baseLng + 0.02, baseLat);
    const bounds = {
      swLat: baseLat - 0.008,
      swLng: baseLng - 0.004,
      neLat: baseLat + 0.004,
      neLng: baseLng + 0.004,
    };

    const ribbon200 = buildNearshoreCoastalRibbon([ocean], bounds, {
      maxReachM: 200,
      alongSpacingM: 120,
      offshoreSteps: 3,
    });
    expect(ribbon200.length).toBeGreaterThan(0);
    for (const c of ribbon200) {
      expect(c.distFromShoreM).toBeGreaterThan(0);
      expect(c.distFromShoreM).toBeLessThanOrEqual(200.1);
      expect('walkAccessScore' in c).toBe(false);
    }

    const ribbon100 = buildNearshoreCoastalRibbon([ocean], bounds, {
      maxReachM: 100,
      alongSpacingM: 120,
      offshoreSteps: 3,
    });
    expect(ribbon100.length).toBeGreaterThan(0);
    for (const c of ribbon100) {
      expect(c.distFromShoreM).toBeLessThanOrEqual(100.1);
    }
  });

  it('distinguishes enclosed inner harbor (constricted, low exchange) from exposed headland (open, high exchange)', () => {
    // Enclosed inner harbor basin: 160m x 160m water pocket with narrow 30m exit channel to ocean
    const p1 = offsetDeg(baseLat, 80, 80);
    const pocket = boxPoly(baseLng - p1.dLng, baseLat - p1.dLat, baseLng + p1.dLng, baseLat + p1.dLat, 'ocean');
    const c1 = offsetDeg(baseLat, 15, 300);
    const channel = boxPoly(baseLng + p1.dLng, baseLat - c1.dLat, baseLng + c1.dLng, baseLat + c1.dLat, 'ocean');
    const o1 = offsetDeg(baseLat, 1500, 1500);
    const farOceanEast = boxPoly(baseLng + c1.dLng, baseLat - o1.dLat, baseLng + o1.dLng, baseLat + o1.dLat, 'ocean');

    const harborStatic = computeHydroExchangeStatic(baseLat, baseLng, [pocket, channel, farOceanEast], 0);
    const harborDyn = computeDynamicHydroFeatures(
      {
        id: 'h1',
        lat: baseLat,
        lng: baseLng,
        distFromShoreM: 60,
        coastTangentDeg: 0,
        isProhibited: false,
        ...harborStatic,
      },
      0.5,
      90
    );

    expect(harborStatic.harborConstrictionIdx).toBeGreaterThan(0.65);
    expect(harborDyn.waterExchangeIdx).toBeLessThan(0.35);

    // Exposed headland: open water across N/E/S (180°+ open out to 2km)
    const exp = offsetDeg(baseLat, 2000, 2000);
    const openSeaEast = boxPoly(baseLng - 0.0001, baseLat - exp.dLat, baseLng + exp.dLng, baseLat + exp.dLat, 'ocean');
    const headlandStatic = computeHydroExchangeStatic(baseLat, baseLng, [openSeaEast], 0);
    const headlandDyn = computeDynamicHydroFeatures(
      {
        id: 'e1',
        lat: baseLat,
        lng: baseLng,
        distFromShoreM: 80,
        coastTangentDeg: 0,
        isProhibited: false,
        ...headlandStatic,
      },
      0.8,
      0
    );
    expect(headlandStatic.harborConstrictionIdx).toBeLessThan(0.25);
    expect(headlandDyn.waterExchangeIdx).toBeGreaterThan(0.7);
  });

  it('detectOsmRiverMouths ignores streams and narrow rivers (<20m), detects wide river (>=20m) touching marine water', () => {
    const sea = boxPoly(baseLng - 0.01, baseLat - 0.01, baseLng + 0.01, baseLat, 'ocean');
    // Wide river (60m wide) flowing south into sea (overlapping sea boundary at baseLat)
    const wideOff = offsetDeg(baseLat, 500, 30);
    const wideRiver = boxPoly(baseLng - wideOff.dLng, baseLat - 0.00005, baseLng + wideOff.dLng, baseLat + wideOff.dLat, 'river');
    // Narrow river (10m wide)
    const narrowOff = offsetDeg(baseLat, 300, 5);
    const narrowRiver = boxPoly(baseLng + 0.003 - narrowOff.dLng, baseLat - 0.00005, baseLng + 0.003 + narrowOff.dLng, baseLat + narrowOff.dLat, 'river');
    // Stream (wide polygon labeled stream -> must be ignored)
    const stream = boxPoly(baseLng - 0.004 - wideOff.dLng, baseLat - 0.00005, baseLng - 0.004 + wideOff.dLng, baseLat + wideOff.dLat, 'stream');

    const mouths = detectOsmRiverMouths([sea, wideRiver, narrowRiver, stream]);
    expect(mouths.length).toBe(1);
    expect(mouths[0].lat).toBeCloseTo(baseLat, 3);
    expect(mouths[0].lng).toBeCloseTo(baseLng, 3);
  });

  it('evaluateFreshwaterPlume applies downstream > 2x upstream advection asymmetry under elevated discharge', () => {
    const estuary = {
      id: 'test_est',
      name: '테스트강',
      lat: baseLat,
      lng: baseLng,
      basinAreaKm2: 1000,
      baselineDischargeM3s: 40,
      hasEstuaryDam: false,
      source: 'kr_master' as const,
    };
    const dischargeMap = {
      test_est: { dischargeM3s: 160, baselineMedianM3s: 40, anomalyRatio: 4.0 },
    };

    const d = offsetDeg(baseLat, 0, 800);
    // Current flowing east (90°): downstream is +dLng, upstream is -dLng
    const downstream = evaluateFreshwaterPlume(baseLat, baseLng + d.dLng, [estuary], dischargeMap, 90, 20);
    const upstream = evaluateFreshwaterPlume(baseLat, baseLng - d.dLng, [estuary], dischargeMap, 90, 20);

    expect(downstream.dischargeAnomalyRatio).toBeCloseTo(4.0, 2);
    expect(downstream.freshwaterPlumeIdx).toBeGreaterThan(upstream.freshwaterPlumeIdx * 2.0);
  });

  it('masks prohibited zones 100% in buildNearshoreCoastalRibbon', () => {
    const ocean = boxPoly(baseLng - 0.02, baseLat - 0.02, baseLng + 0.02, baseLat);
    const bounds = {
      swLat: baseLat - 0.004,
      swLng: baseLng - 0.004,
      neLat: baseLat + 0.002,
      neLng: baseLng + 0.004,
    };
    const zone: ProhibitedZoneFeature = {
      type: 'Feature',
      properties: {
        zone_id: 'z1',
        zone_name: '금지구역',
        tier: 'confirmed_polygon',
        restriction_scope: 'all_year',
        reason: 'test',
        source_agency: 'test',
        verified_at: '2026-12-31',
      },
      geometry: {
        type: 'Polygon',
        coordinates: [[
          [baseLng - 0.002, baseLat - 0.003],
          [baseLng + 0.002, baseLat - 0.003],
          [baseLng + 0.002, baseLat + 0.001],
          [baseLng - 0.002, baseLat + 0.001],
          [baseLng - 0.002, baseLat - 0.003],
        ]],
      },
    };

    const allCells = buildNearshoreCoastalRibbon([ocean], bounds, {
      maxReachM: 200,
      alongSpacingM: 120,
      offshoreSteps: 3,
      prohibitedZones: [zone],
      excludeProhibited: false,
    });
    expect(allCells.some((c) => c.isProhibited)).toBe(true);

    const filteredCells = buildNearshoreCoastalRibbon([ocean], bounds, {
      maxReachM: 200,
      alongSpacingM: 120,
      offshoreSteps: 3,
      prohibitedZones: [zone],
      excludeProhibited: true,
    });
    expect(filteredCells.every((c) => !c.isProhibited)).toBe(true);
    expect(filteredCells.length).toBeLessThan(allCells.length);
  });

  it('dynamic pass over 100 static cells finishes under 25ms', () => {
    const cells = Array.from({ length: 100 }, (_, i) => ({
      id: `c${i}`,
      lat: baseLat - (i % 10) * 0.0005,
      lng: baseLng + Math.floor(i / 10) * 0.001,
      distFromShoreM: 100,
      coastTangentDeg: 90,
      openness50m: 0.5,
      openness150m: 0.5,
      openness400m: 0.45,
      openness1000m: 0.6,
      harborConstrictionIdx: 0.15,
      isProhibited: false,
    }));
    const estuary = {
      id: 'kr_nakdong',
      name: '낙동강',
      lat: baseLat,
      lng: baseLng,
      basinAreaKm2: 23384,
      baselineDischargeM3s: 465,
      hasEstuaryDam: true,
      source: 'kr_master' as const,
    };
    const dmap = { kr_nakdong: { dischargeM3s: 900, baselineMedianM3s: 465, anomalyRatio: 1.94 } };

    const t0 = performance.now();
    for (const c of cells) {
      computeDynamicHydroFeatures(c, 0.6, 120);
      evaluateFreshwaterPlume(c.lat, c.lng, [estuary], dmap, 120, 15);
    }
    const elapsed = performance.now() - t0;
    expect(elapsed).toBeLessThan(25);
  });
});
