import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import {
  computeViewportScoreRange,
  describeCellRelativeStrength,
  extractEddySeamSegments,
  findNearestScoredCell,
  getTopCoastalCells,
  localizeMlFactorLabel,
  rasterizeCoastalContourGrid,
  scoreCoastalCellsAtTimestep,
  scoreToHeatmapRgba,
} from './coastalHeatmapModel';
import {
  runCoastalDynamicPass,
  runCoastalStaticPass,
  type CoastalEvaluatedCell,
} from '../workers/coastalHeatmapCore';
import type { WaterFeatureLike } from '../core/geometry/waterRaycaster';
import type { ExFishMlBundle } from '../core/ml/types';
import type { FishingSpot, MarineData, TideDayInfo, WeatherData } from '../types';

const bundleGzPath = path.resolve(process.cwd(), 'public/models/exfish-ml-v1.json.gz');
function loadRealBundle(): ExFishMlBundle {
  return JSON.parse(zlib.gunzipSync(fs.readFileSync(bundleGzPath)).toString('utf8'));
}

const syntheticWater: WaterFeatureLike[] = [
  {
    properties: { class: 'ocean' },
    geometry: {
      type: 'Polygon',
      coordinates: [
        [
          [129.42, 36.84],
          [129.44, 36.84],
          [129.44, 36.86],
          [129.42, 36.86],
          [129.42, 36.84],
        ],
      ],
    },
  },
];

const syntheticBounds = {
  swLat: 36.84,
  swLng: 129.415,
  neLat: 36.86,
  neLng: 129.44,
};

const baseSpot: FishingSpot = {
  id: 'hm-spot',
  user_id: 'u1',
  author_name: 'tester',
  is_public: true,
  name: '동해 연안',
  spot_type: 'BREAKWATER',
  lat: 36.85,
  lng: 129.42,
  directions: '',
  photo_urls: [],
  fishing_methods: ['LURE'],
  target_species: ['볼락', '우럭', '광어', '감성돔', '무늬오징어'],
  created_at: '2026-12-31T00:00:00Z',
};

const baseWeather: WeatherData = {
  temp: 22,
  apparentTemp: 22,
  humidity: 60,
  weatherCode: 0,
  weatherText: '맑음',
  windSpeed: 3.0,
  windDirection: 270,
  windGust: 4.5,
  pressureMslHpa: 1012,
  pressureDelta3h: -1.4,
  pressureDelta6h: -2.2,
  precip24hMm: 0,
  precip72hMm: 2,
  cloudCoverPct: 25,
  hourly: { time: [], temp: [], windSpeed: [], windDirection: [], pop: [] },
};

const baseMarine: MarineData = {
  seaSurfaceTemp: 20.5,
  waveHeight: 0.45,
  waveDirection: 90,
  wavePeriod: 5.5,
  currentVelocity: 0.35,
  currentDirection: 0,
};

const baseTide: TideDayInfo = {
  lunarDateStr: '',
  mulNumber: 8,
  mulText: '8물',
  highTides: [],
  lowTides: [],
  hourlyCurve: Array.from({ length: 24 }, (_, h) => ({
    hour: h,
    timeStr: `${String(h).padStart(2, '0')}:00`,
    height: 250 + Math.round(60 * Math.sin((h / 12) * Math.PI)),
    stateText: h % 6 === 0 ? '물돌이(정조)' : h % 12 < 6 ? '들물' : '날물',
    normalizedSlope: Number(Math.cos((h / 12) * Math.PI).toFixed(2)),
  })),
  hourly72Curve: [],
  threeDays: [],
  sunrise: '06:00',
  sunset: '18:30',
  dawn: '05:30',
  dusk: '19:00',
};

function make100Cells(): CoastalEvaluatedCell[] {
  return Array.from({ length: 100 }, (_, i) => ({
    id: `cell-${i}`,
    lat: 36.84 + i * 0.0005,
    lng: 129.422 + (i % 4) * 0.0004,
    distFromShoreM: 30 + (i % 4) * 50,
    harborConstrictionIdx: i < 30 ? 0.72 : 0.14,
    depthM: 4 + (i % 5) * 1.5,
    flowCoastAlignment: i < 30 ? 0.25 : 0.85,
    waterExchangeIdx: i < 30 ? 0.22 : 0.82,
    effectiveLocalCurrentMs: i < 30 ? 0.1 : 0.35,
    currentShadowIdx: i < 30 ? 0.65 : 0.1,
    windExposure: i < 30 ? 0.45 : 0.85,
    waveExposure: i < 30 ? 0.35 : 0.8,
    localWindSpeedMs: 3.0,
    localSwellH: 0.4,
    localChopH: 0.05,
    effectiveWaveH: 0.45,
    surfaceTurbulenceIdx: 0.05,
    shallowOrbitalIdx: 0.05,
    eddySeamIdx: i % 10 === 5 ? 0.65 : 0.1,
    seaNormalDeg: i < 30 ? 90 : 0,
    alongSpacingUsedM: 50,
    cornerConvexity: i % 10 === 5 ? 0.75 : 0.1,
    reefCue: i < 30 ? 0.2 : 0.75,
    substrate: i < 30
      ? { rock: 0.15, sand: 0.35, mud: 0.4, mixed: 0.1 }
      : { rock: 0.7, sand: 0.15, mud: 0.05, mixed: 0.1 },
    nearestEstuaryId: null,
    estuaryProximityM: 5000,
    dischargeAnomalyRatio: 1.0,
    plumeRadiusM: 500,
    freshwaterPlumeIdx: 0,
    runoffTurbidityProxy: 0,
  }));
}

describe('coastalHeatmapModel (Phase 4B TDD)', () => {
  it('recomputes nearshore ribbon cells strictly clamped to 100m, 200m, and 300m', () => {
    for (const reach of [100, 200, 300]) {
      const cache = runCoastalStaticPass({
        waterFeatures: syntheticWater,
        bounds: syntheticBounds,
        maxReachM: reach,
        alongSpacingM: 120,
        offshoreSteps: 3,
        maxCells: 120,
      });
      expect(cache.staticCells.length).toBeGreaterThan(0);
      expect(cache.staticCells.every((c) => c.distFromShoreM <= reach + 1e-6)).toBe(true);
      const dyn = runCoastalDynamicPass(cache, {
        offsetHours: 0,
        currentVelMs: 0.35,
        currentDirDeg: 0,
      });
      expect(dyn.cells).toHaveLength(cache.staticCells.length);
    }
  });

  it('re-scores 100 coastal cells across +0h / +6h / +12h in < 20ms per timestep and reflects time shifts', () => {
    const bundle = loadRealBundle();
    const cells = make100Cells();
    const baseTime = new Date(2026, 9, 15, 6, 0, 0); // 06:00 dawn

    // Warm up JIT once
    scoreCoastalCellsAtTimestep({
      bundle,
      cells,
      spot: baseSpot,
      weather: baseWeather,
      marine: baseMarine,
      tide: baseTide,
      targetDate: baseTime,
    });

    const outputs = [0, 6, 12].map((h) => {
      const dt = new Date(baseTime.getTime() + h * 3600 * 1000);
      const t0 = performance.now();
      const scored = scoreCoastalCellsAtTimestep({
        bundle,
        cells,
        spot: baseSpot,
        weather: baseWeather,
        marine: { ...baseMarine, currentDirection: (h * 30) % 360 },
        tide: baseTide,
        targetDate: dt,
      });
      const elapsed = performance.now() - t0;
      expect(elapsed).toBeLessThan(20);
      return scored;
    });

    // Open headland (cell-50) should outscore stagnant inner harbor (cell-5)
    expect(outputs[0][50].mlBiteScore).toBeGreaterThanOrEqual(outputs[0][5].mlBiteScore);

    // Scores must genuinely vary across +0h (dawn) vs +6h (noon) vs +12h (dusk)
    const sig0 = outputs[0].slice(0, 10).map((c) => c.mlBiteScore).join(',');
    const sig6 = outputs[1].slice(0, 10).map((c) => c.mlBiteScore).join(',');
    expect(sig0).not.toBe(sig6);
  });

  it('selects top 3 spatially separated hotspots and locates nearest tapped cell', () => {
    const bundle = loadRealBundle();
    const scored = scoreCoastalCellsAtTimestep({
      bundle,
      cells: make100Cells(),
      spot: baseSpot,
      weather: baseWeather,
      marine: baseMarine,
      tide: baseTide,
      targetDate: new Date(2026, 9, 15, 18, 30, 0),
    });

    const top3 = getTopCoastalCells(scored, 3, 100);
    expect(top3.length).toBe(3);
    expect(top3[0].mlBiteScore).toBeGreaterThanOrEqual(top3[1].mlBiteScore);
    expect(top3[1].mlBiteScore).toBeGreaterThanOrEqual(top3[2].mlBiteScore);

    const hit = findNearestScoredCell(scored, scored[10].lat, scored[10].lng, 180);
    expect(hit?.id).toBe(scored[10].id);
    const miss = findNearestScoredCell(scored, 36.5, 129.0, 180);
    expect(miss).toBeNull();
  });

  it('returns valid RGBA colors across [0..100] and falls back cleanly when bundle is null', () => {
    for (const s of [0, 35, 55, 72, 95]) {
      expect(scoreToHeatmapRgba(s)).toMatch(/^rgba\(\d+,\s*\d+,\s*\d+,\s*[\d.]+\)$/);
    }

    const fallback = scoreCoastalCellsAtTimestep({
      bundle: null,
      cells: make100Cells().slice(0, 5),
      spot: baseSpot,
      weather: baseWeather,
      marine: baseMarine,
      tide: baseTide,
      targetDate: new Date(2026, 9, 15, 18, 30, 0),
    });
    expect(fallback).toHaveLength(5);
    expect(fallback.every((c) => c.isFallback && c.mlBiteScore === c.detBiteScore)).toBe(true);

    const lblJa = localizeMlFactorLabel(
      { code: 'STORM_CORE_SUPPRESSION', direction: 'down', impact: 34, label: 'test' },
      'ja'
    );
    const lblEn = localizeMlFactorLabel(
      { code: 'COLD_WATER_SHOCK', direction: 'down', impact: 28, label: 'test' },
      'en'
    );
    expect(lblJa.length).toBeGreaterThan(2);
    expect(lblEn.length).toBeGreaterThan(2);
  });

  it('describes cell relative strength against viewport peers in ko/ja/en', () => {
    const bundle = loadRealBundle();
    const scored = scoreCoastalCellsAtTimestep({
      bundle,
      cells: make100Cells(),
      spot: baseSpot,
      weather: baseWeather,
      marine: baseMarine,
      tide: baseTide,
      targetDate: new Date(2026, 9, 15, 18, 30, 0),
    });

    const strongCell = scored[50];
    const weakCell = scored[5];

    const strongKo = describeCellRelativeStrength(strongCell, scored, 'ko');
    const weakKo = describeCellRelativeStrength(weakCell, scored, 'ko');
    const strongJa = describeCellRelativeStrength(strongCell, scored, 'ja');
    const strongEn = describeCellRelativeStrength(strongCell, scored, 'en');

    expect(strongKo.length).toBeGreaterThan(4);
    expect(weakKo.length).toBeGreaterThan(4);
    expect(strongKo).not.toBe(weakKo);
    expect(strongJa).toMatch(/周辺平均/);
    expect(strongEn).toMatch(/avg/i);
  });

  it('rasterizes continuous contour gradient field without gaps between neighboring cells', () => {
    const rgba = rasterizeCoastalContourGrid(
      [
        { x: 40, y: 40, score: 82, radiusPx: 32 },
        { x: 64, y: 40, score: 62, radiusPx: 32 },
        { x: 88, y: 40, score: 42, radiusPx: 32 },
      ],
      128,
      80,
      4
    );

    expect(rgba.gw).toBe(32);
    expect(rgba.gh).toBe(20);
    expect(rgba.pixels.length).toBe(32 * 20 * 4);

    // Midpoint between (40,40) and (64,40) at grid cell (13, 10) -> x=52, y=40 MUST be filled continuously (alpha > 0)
    const midIdx = (10 * rgba.gw + 13) * 4;
    expect(rgba.pixels[midIdx + 3]).toBeGreaterThan(80);

    // Far corner (0, 0) outside kernel radius must remain transparent (alpha === 0)
    expect(rgba.pixels[3]).toBe(0);
  });

  it('caps coastal heatmap mlConditionScore and Top 3 ranking under gale wind / high swell despite high nocturnal bite score', () => {
    const bundle = loadRealBundle();
    const galeCells = scoreCoastalCellsAtTimestep({
      bundle,
      cells: make100Cells().slice(0, 10),
      spot: { ...baseSpot, lat: 33.52, lng: 126.53, target_species: ['풀치(갈치)', '갈치'] },
      weather: { ...baseWeather, windSpeed: 12.5, windGust: 17.5, pressureMslHpa: 1002 },
      marine: { ...baseMarine, seaSurfaceTemp: 18.4, waveHeight: 2.3, wavePeriod: 8.0 },
      tide: baseTide,
      targetDate: new Date(2026, 11, 31, 0, 0, 0), // Midnight nocturnal peak for hairtail
    });

    // Even if nocturnal bite score is high, condition score must stay safety-capped under gale wind & 2.3m swell
    expect(galeCells[0].mlBiteScore).toBeGreaterThan(galeCells[0].mlConditionScore);
    expect(galeCells[0].mlConditionScore).toBeLessThanOrEqual(45);

    const top3 = getTopCoastalCells(galeCells, 3, 100);
    expect(top3[0].mlConditionScore).toBeGreaterThanOrEqual(top3[1].mlConditionScore);
    expect(top3[1].mlConditionScore).toBeGreaterThanOrEqual(top3[2].mlConditionScore);
  });

  it('differentiates leeward eddy-tip rocky reef vs windward shadowed cell under identical global weather', () => {
    const bundle = loadRealBundle();
    const cellLeeward: CoastalEvaluatedCell = {
      ...make100Cells()[50],
      id: 'lee_tip_reef',
      seaNormalDeg: 0, // North-facing: tailwind when wind FROM South (180°)
      harborConstrictionIdx: 0.12,
      waterExchangeIdx: 0.85,
      effectiveLocalCurrentMs: 0.42,
      currentShadowIdx: 0.05,
      windExposure: 0.28,
      waveExposure: 0.22,
      localWindSpeedMs: 1.8,
      localSwellH: 0.26,
      localChopH: 0.03,
      effectiveWaveH: 0.29,
      surfaceTurbulenceIdx: 0.04,
      shallowOrbitalIdx: 0.02,
      eddySeamIdx: 0.8,
      cornerConvexity: 0.8,
      depthM: 7.5,
      reefCue: 0.82,
      substrate: { rock: 0.78, sand: 0.12, mud: 0.02, mixed: 0.08 },
    };
    const cellWindward: CoastalEvaluatedCell = {
      ...make100Cells()[5],
      id: 'windward_shadow',
      seaNormalDeg: 180, // South-facing: headwind when wind FROM South (180°)
      harborConstrictionIdx: 0.65,
      waterExchangeIdx: 0.18,
      effectiveLocalCurrentMs: 0.05,
      currentShadowIdx: 0.85,
      windExposure: 0.98,
      waveExposure: 0.95,
      localWindSpeedMs: 6.4,
      localSwellH: 1.14,
      localChopH: 0.38,
      effectiveWaveH: 1.52,
      surfaceTurbulenceIdx: 0.62,
      shallowOrbitalIdx: 0.78,
      eddySeamIdx: 0.05,
      cornerConvexity: 0.05,
      depthM: 2.5,
      reefCue: 0.12,
      substrate: { rock: 0.08, sand: 0.32, mud: 0.52, mixed: 0.08 },
    };

    const scored = scoreCoastalCellsAtTimestep({
      bundle,
      cells: [cellLeeward, cellWindward],
      spot: { ...baseSpot, target_species: ['우럭', '볼락'] },
      weather: { ...baseWeather, windSpeed: 6.5, windDirection: 180, windGust: 9.0 },
      marine: { ...baseMarine, waveHeight: 1.2, waveDirection: 180, currentVelocity: 0.35, currentDirection: 180 },
      tide: baseTide,
      targetDate: new Date(2026, 9, 15, 19, 0, 0),
    });

    const a = scored[0];
    const b = scored[1];
    expect(a.mlConditionScore - b.mlConditionScore).toBeGreaterThanOrEqual(15);
    expect(a.fishHydroScore - b.fishHydroScore).toBeGreaterThanOrEqual(15);
    expect(a.viewportPercentile).toBeGreaterThan(b.viewportPercentile);
  });

  it('stretches narrow viewport score range [42..64] across blue->red ramp via relative normalization', () => {
    const mockCells = [
      { ...make100Cells()[0], detBiteScore: 42, mlBiteScore: 42, mlConditionScore: 42, fishHydroScore: 42, cellEnvScore: 60, windClass: 'CROSSWIND' as const, viewportPercentile: 0, hitProbPct: 30, topSpeciesName: '우럭', topSpeciesScore: 42, speciesBreakdown: [], topFactors: [], isFallback: false },
      { ...make100Cells()[1], detBiteScore: 53, mlBiteScore: 53, mlConditionScore: 53, fishHydroScore: 53, cellEnvScore: 65, windClass: 'CROSSWIND' as const, viewportPercentile: 50, hitProbPct: 50, topSpeciesName: '우럭', topSpeciesScore: 53, speciesBreakdown: [], topFactors: [], isFallback: false },
      { ...make100Cells()[2], detBiteScore: 64, mlBiteScore: 64, mlConditionScore: 64, fishHydroScore: 64, cellEnvScore: 70, windClass: 'TAILWIND' as const, viewportPercentile: 100, hitProbPct: 70, topSpeciesName: '우럭', topSpeciesScore: 64, speciesBreakdown: [], topFactors: [], isFallback: false },
    ];

    const range = computeViewportScoreRange(mockCells, 'shoreline_env');
    expect(range.min).toBeLessThanOrEqual(45);
    expect(range.max).toBeGreaterThanOrEqual(61);

    const grid = rasterizeCoastalContourGrid(
      [
        { x: 20, y: 20, score: 42, radiusPx: 20 },
        { x: 100, y: 20, score: 64, radiusPx: 20 },
      ],
      120,
      40,
      4,
      range
    );

    // Left cell (42 -> low relative -> cool blue: B > R)
    const leftOff = (5 * grid.gw + 5) * 4;
    expect(grid.pixels[leftOff + 2]).toBeGreaterThan(grid.pixels[leftOff]);

    // Right cell (64 -> high relative -> warm red/amber: R > B)
    const rightOff = (5 * grid.gw + 25) * 4;
    expect(grid.pixels[rightOff]).toBeGreaterThan(grid.pixels[rightOff + 2]);
  });

  it('extracts eddy seam segments connecting only adjacent high-eddy cells', () => {
    const base = {
      ...make100Cells()[0],
      detBiteScore: 60, mlBiteScore: 60, mlConditionScore: 60, fishHydroScore: 60, cellEnvScore: 65,
      windClass: 'CROSSWIND' as const, viewportPercentile: 50, hitProbPct: 50,
      topSpeciesName: '우럭', topSpeciesScore: 60, speciesBreakdown: [], topFactors: [], isFallback: false,
    };
    const e1 = { ...base, id: 'e1', lat: 35.1000, lng: 129.0000, eddySeamIdx: 0.72 };
    const e2 = { ...base, id: 'e2', lat: 35.1004, lng: 129.0000, eddySeamIdx: 0.68 }; // ~44m away
    const eFar = { ...base, id: 'eFar', lat: 35.1050, lng: 129.0000, eddySeamIdx: 0.85 }; // ~556m away
    const low = { ...base, id: 'low', lat: 35.1002, lng: 129.0000, eddySeamIdx: 0.15 };

    const segs = extractEddySeamSegments([e1, e2, eFar, low], 90);
    expect(segs).toHaveLength(1);
    expect(segs[0].a.id).toBe('e1');
    expect(segs[0].b.id).toBe('e2');
  });
});
