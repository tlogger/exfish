import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { inferPointMl, predictRawFromBundle } from './mlInference';
import type { ExFishMlBundle, MlPointEnvInput } from './types';
import type { CoastRegion } from '../../utils/speciesDatabase';
import { SPECIES_ENCYCLOPEDIA } from '../../utils/speciesDatabase';
import type { FishingSpot, MarineData, TideDayInfo, WeatherData } from '../../types';

const bundleGzPath = path.resolve(process.cwd(), 'public/models/exfish-ml-v1.json.gz');
const parityFixturePath = path.resolve(process.cwd(), 'ml/tests/fixtures/ml_parity_1000.json');

function loadRealBundle(): ExFishMlBundle {
  return JSON.parse(zlib.gunzipSync(fs.readFileSync(bundleGzPath)).toString('utf8'));
}

function makeBaseInput(overrides: Partial<MlPointEnvInput> = {}): MlPointEnvInput {
  const spot: FishingSpot = {
    id: 'inf-spot',
    user_id: 'u1',
    author_name: 'tester',
    is_public: true,
    name: '테스트 포인트',
    spot_type: 'BREAKWATER',
    lat: 36.85,
    lng: 129.42,
    directions: '',
    photo_urls: [],
    fishing_methods: ['LURE'],
    target_species: ['무늬오징어', '우럭', '광어', '감성돔', '볼락'],
    casting_start_deg: 70,
    casting_end_deg: 110,
    created_at: '2026-12-31T00:00:00Z',
  };
  const weather: WeatherData = {
    temp: 24,
    apparentTemp: 24,
    humidity: 60,
    weatherCode: 0,
    weatherText: '맑음',
    windSpeed: 2.5,
    windDirection: 270, // tailwind toward East (90)
    windGust: 3.5,
    pressureMslHpa: 1013,
    pressureDelta3h: -0.5,
    pressureDelta6h: -1.0,
    precip24hMm: 0,
    precip72hMm: 2,
    cloudCoverPct: 20,
    hourly: { time: [], temp: [], windSpeed: [], windDirection: [], pop: [] },
  };
  const marine: MarineData = {
    seaSurfaceTemp: 22.0,
    waveHeight: 0.4,
    waveDirection: 90,
    wavePeriod: 5.0,
    currentVelocity: 0.3,
    currentDirection: 10,
  };
  const tide: TideDayInfo = {
    lunarDateStr: '',
    mulNumber: 8,
    mulText: '8물',
    highTides: [],
    lowTides: [],
    hourlyCurve: [{ hour: 19, timeStr: '19:00', height: 300, stateText: '들물', normalizedSlope: 0.65 }],
    hourly72Curve: [],
    threeDays: [],
    sunrise: '05:45',
    sunset: '19:15',
    dawn: '05:15',
    dusk: '19:45',
  };
  return {
    spot,
    weather,
    marine,
    tide,
    targetDate: new Date(2026, 7, 15, 19, 10, 0), // Aug dusk golden hour
    actualDepthM: 7.0,
    hydro: {
      openness1000m: 0.8,
      harborConstrictionIdx: 0.12,
      waterExchangeIdx: 0.82,
      effectiveLocalCurrentMs: 0.28,
      freshwaterPlumeIdx: 0.0,
      dischargeAnomalyRatio: 1.0,
      depthM: 7.0,
      reefCue: 0.65,
    },
    ...overrides,
  };
}

describe('mlInference (1,000-vector Python↔TS parity, invariants, Top 4~6, fallback, latency)', () => {
  it('matches Python bundle_infer.py across all 1,000 parity vectors (< 1e-4 max error)', () => {
    const bundle = loadRealBundle();
    const fixture = JSON.parse(fs.readFileSync(parityFixturePath, 'utf8'));
    expect(fixture.samples).toHaveLength(1000);

    let maxDeltaErr = 0;
    let maxLogitErr = 0;
    let maxProbErr = 0;

    for (const s of fixture.samples) {
      const vec = (s.features as (number | null)[]).map((v) => (v === null ? Number.NaN : v));
      const actual = predictRawFromBundle(bundle, vec, s.region as CoastRegion);
      maxDeltaErr = Math.max(maxDeltaErr, Math.abs(actual.deltaBiteRaw - s.expected.deltaBiteRaw));
      maxLogitErr = Math.max(maxLogitErr, Math.abs(actual.hitLogitRaw - s.expected.hitLogitRaw));
      maxProbErr = Math.max(maxProbErr, Math.abs(actual.hitProb - s.expected.hitProb));
    }

    expect(maxDeltaErr).toBeLessThan(1e-4);
    expect(maxLogitErr).toBeLessThan(1e-4);
    expect(maxProbErr).toBeLessThan(1e-4);
  });

  it('enforces survival temp shock (<=10) and strict inactive time (<=15) locks even with +30 residual', () => {
    const bundle = loadRealBundle();
    // Create a synthetic bundle that always pushes +30 residual
    const boostBundle: ExFishMlBundle = {
      ...bundle,
      weights: { gbdt: 1.0, resmlp: 0.0 },
      gbdtDelta: { baseScore: 30, trees: [] },
      gbdtHitLogit: { baseScore: 3, trees: [] },
      regionalAdapters: {},
    };

    // Temp stress: 0.5°C SST (below survival min for 무늬오징어)
    const tempInput = makeBaseInput({
      favoriteSpecies: ['무늬오징어'],
      marine: { seaSurfaceTemp: 0.5, waveHeight: 0.3, waveDirection: 90, wavePeriod: 5, currentVelocity: 0.25, currentDirection: 0 },
    });
    const tempRes = inferPointMl(boostBundle, tempInput);
    expect(tempRes.speciesResults[0].isTempStress).toBe(true);
    expect(tempRes.speciesResults[0].mlScore).toBeLessThanOrEqual(10);

    // Strict inactive: strictly nocturnal 풀치(갈치) at shallow noon (5m)
    const timeInput = makeBaseInput({
      favoriteSpecies: ['풀치(갈치)'],
      targetDate: new Date(2026, 7, 15, 12, 30, 0),
      actualDepthM: 5.0,
      marine: { seaSurfaceTemp: 21.0, waveHeight: 0.3, waveDirection: 90, wavePeriod: 5, currentVelocity: 0.25, currentDirection: 0 },
    });
    const timeRes = inferPointMl(boostBundle, timeInput);
    expect(timeRes.speciesResults[0].isStrictlyInactive).toBe(true);
    expect(timeRes.speciesResults[0].mlScore).toBeLessThanOrEqual(15);
  });

  it('applies East Sea summer cold-water shock guard sharply vs normal August day at same SST', () => {
    const bundle = loadRealBundle();
    const normal = inferPointMl(
      bundle,
      makeBaseInput({
        favoriteSpecies: ['무늬오징어'],
        coldWater: { sstObsDelta24h: 0, sstObsMinusModel: 0, ekmanUpwellingIdx48h: 0.2 },
      })
    );
    const shock = inferPointMl(
      bundle,
      makeBaseInput({
        favoriteSpecies: ['무늬오징어'],
        coldWater: { sstObsDelta24h: -5.5, sstObsMinusModel: -3.5, ekmanUpwellingIdx48h: 3.1 },
      })
    );
    expect(shock.isColdWaterShock).toBe(true);
    expect(shock.mlBiteScore).toBeLessThan(normal.mlBiteScore - 15);
    expect(shock.topFactors.some((f) => f.code === 'COLD_WATER_SHOCK')).toBe(true);
  });

  it('strictly enforces environment safety cap (env <= 35 => condition <= env + 10) even if ML bite is 100', () => {
    const bundle = loadRealBundle();
    const boostBundle: ExFishMlBundle = {
      ...bundle,
      weights: { gbdt: 1.0, resmlp: 0.0 },
      gbdtDelta: { baseScore: 60, trees: [] },
      gbdtHitLogit: { baseScore: 5, trees: [] },
      regionalAdapters: {},
    };
    const hazard = inferPointMl(
      boostBundle,
      makeBaseInput({
        weather: {
          temp: 20,
          apparentTemp: 18,
          humidity: 90,
          weatherCode: 95, // thunderstorm hazard!
          weatherText: '뇌우',
          windSpeed: 12.5,
          windDirection: 90, // strong headwind
          windGust: 16.5,
          hourly: { time: [], temp: [], windSpeed: [], windDirection: [], pop: [] },
        },
        marine: {
          seaSurfaceTemp: 22,
          waveHeight: 2.2, // dangerous swell!
          waveDirection: 90,
          wavePeriod: 10.0,
          currentVelocity: 0.4,
          currentDirection: 90,
        },
      })
    );
    expect(hazard.envScore).toBeLessThanOrEqual(35);
    expect(hazard.isSafetyCapped).toBe(true);
    expect(hazard.mlConditionScore).toBeLessThanOrEqual(hazard.envScore + 10);
  });

  it('compresses 20+ species pool to top 4~6 active species without diluting score', () => {
    const bundle = loadRealBundle();
    const fullPool = Object.keys(SPECIES_ENCYCLOPEDIA);
    const res = inferPointMl(
      bundle,
      makeBaseInput({
        favoriteSpecies: undefined,
        candidateSpeciesPool: fullPool,
      })
    );
    expect(res.selectedSpecies.length).toBeGreaterThanOrEqual(4);
    expect(res.selectedSpecies.length).toBeLessThanOrEqual(6);
    expect(res.speciesResults).toHaveLength(res.selectedSpecies.length);
  });

  it('falls back cleanly to deterministic scores when bundle is null', () => {
    const res = inferPointMl(null, makeBaseInput());
    expect(res.isFallback).toBe(true);
    expect(res.bundleVersion).toBeNull();
    expect(res.mlBiteScore).toBe(res.detBiteScore);
    expect(res.mlConditionScore).toBe(res.detConditionScore);
  });

  it('runs 100 coastal-cell predictions within < 20ms latency budget', () => {
    const bundle = loadRealBundle();
    const fixture = JSON.parse(fs.readFileSync(parityFixturePath, 'utf8'));
    const vecs = fixture.samples.slice(0, 100).map((s: any) => ({
      reg: s.region as CoastRegion,
      x: (s.features as (number | null)[]).map((v) => (v === null ? Number.NaN : v)),
    }));
    // Warm up JIT
    for (const v of vecs) predictRawFromBundle(bundle, v.x, v.reg);

    const t0 = performance.now();
    for (const v of vecs) {
      predictRawFromBundle(bundle, v.x, v.reg);
    }
    const elapsedMs = performance.now() - t0;
    expect(elapsedMs).toBeLessThan(20);
  });
});
