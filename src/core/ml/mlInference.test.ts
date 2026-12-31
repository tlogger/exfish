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
const parity2000FixturePath = path.resolve(process.cwd(), 'ml/tests/fixtures/ml_parity_2000.json');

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

  it('matches Python across 2,000 normal+exceptional parity vectors (< 1e-4) and achieves low tail RMSE', () => {
    const bundle = loadRealBundle();
    const fixture = JSON.parse(fs.readFileSync(parity2000FixturePath, 'utf8'));
    expect(fixture.samples).toHaveLength(2000);

    let maxDeltaErr = 0;
    let maxLogitErr = 0;
    let maxProbErr = 0;
    let excSqErr = 0;
    let excCount = 0;
    let detExcSqErr = 0;

    for (const s of fixture.samples) {
      const vec = (s.features as (number | null)[]).map((v) => (v === null ? Number.NaN : v));
      const actual = predictRawFromBundle(bundle, vec, s.region as CoastRegion);
      maxDeltaErr = Math.max(maxDeltaErr, Math.abs(actual.deltaBiteRaw - s.expected.deltaBiteRaw));
      maxLogitErr = Math.max(maxLogitErr, Math.abs(actual.hitLogitRaw - s.expected.hitLogitRaw));
      maxProbErr = Math.max(maxProbErr, Math.abs(actual.hitProb - s.expected.hitProb));

      if (s.eventTag !== 'normal' && typeof s.trueDelta === 'number') {
        excSqErr += (actual.deltaBiteRaw - s.trueDelta) ** 2;
        detExcSqErr += (0 - s.trueDelta) ** 2;
        excCount++;
      }
    }

    expect(maxDeltaErr).toBeLessThan(1e-4);
    expect(maxLogitErr).toBeLessThan(1e-4);
    expect(maxProbErr).toBeLessThan(1e-4);
    expect(excCount).toBe(1000);

    const rmseExc = Math.sqrt(excSqErr / excCount);
    const rmseDetExc = Math.sqrt(detExcSqErr / excCount);
    expect(rmseExc).toBeLessThan(5.0);
    expect(rmseExc).toBeLessThan(rmseDetExc * 0.5);
  });

  it('hardens typhoon storm-core suppression (never emits positive BAROMETRIC_DROP)', () => {
    const bundle = loadRealBundle();
    const normal = inferPointMl(
      bundle,
      makeBaseInput({
        favoriteSpecies: ['농어'],
        weather: {
          ...makeBaseInput().weather,
          pressureMslHpa: 1009,
          pressureDelta3h: -2.0,
          pressureDelta6h: -3.2,
          windSpeed: 4.0,
          windGust: 6.0,
        },
      })
    );
    const typhoon = inferPointMl(
      bundle,
      makeBaseInput({
        favoriteSpecies: ['농어'],
        weather: {
          ...makeBaseInput().weather,
          pressureMslHpa: 985,
          pressureDelta3h: -5.8,
          pressureDelta6h: -10.5,
          windSpeed: 15.0,
          windGust: 20.0,
        },
        marine: {
          ...makeBaseInput().marine,
          waveHeight: 2.6,
          wavePeriod: 10.5,
        },
      })
    );
    expect(typhoon.topFactors.some((f) => f.code === 'BAROMETRIC_DROP')).toBe(false);
    expect(typhoon.topFactors.some((f) => f.code === 'STORM_CORE_SUPPRESSION' && f.direction === 'down')).toBe(true);
    expect(typhoon.isSafetyCapped).toBe(true);
    expect(typhoon.mlBiteScore).toBeLessThan(normal.mlBiteScore - 15);
  });

  it('suppresses extreme flood washout even for brackish-tolerant species', () => {
    const bundle = loadRealBundle();
    const res = inferPointMl(
      bundle,
      makeBaseInput({
        favoriteSpecies: ['농어'],
        weather: {
          ...makeBaseInput().weather,
          precip24hMm: 85,
          precip72hMm: 160,
        },
        hydro: {
          openness1000m: 0.55,
          harborConstrictionIdx: 0.25,
          waterExchangeIdx: 0.65,
          freshwaterPlumeIdx: 0.85,
          dischargeAnomalyRatio: 8.0,
          depthM: 6.0,
          reefCue: 0.4,
        },
      })
    );
    expect(res.topFactors.some((f) => f.code === 'FLOOD_WASHOUT')).toBe(true);
    expect(res.topFactors.some((f) => f.code === 'BRACKISH_EDGE_BONUS')).toBe(false);
    expect(res.mlBiteScore).toBeLessThan(45);
  });

  it('detects summer heatwave hypoxia in stagnant inner harbor vs flushed open water', () => {
    const bundle = loadRealBundle();
    const stagnant = inferPointMl(
      bundle,
      makeBaseInput({
        favoriteSpecies: ['우럭'],
        marine: { ...makeBaseInput().marine, seaSurfaceTemp: 29.5 },
        hydro: { openness1000m: 0.2, harborConstrictionIdx: 0.85, waterExchangeIdx: 0.15, depthM: 5.0, reefCue: 0.4 },
      })
    );
    const flushed = inferPointMl(
      bundle,
      makeBaseInput({
        favoriteSpecies: ['우럭'],
        marine: { ...makeBaseInput().marine, seaSurfaceTemp: 29.5 },
        hydro: { openness1000m: 0.85, harborConstrictionIdx: 0.12, waterExchangeIdx: 0.85, depthM: 5.0, reefCue: 0.4 },
      })
    );
    expect(stagnant.topFactors.some((f) => f.code === 'HEATWAVE_HYPOXIA')).toBe(true);
    expect(stagnant.mlBiteScore).toBeLessThanOrEqual(flushed.mlBiteScore);
  });

  it('applies winter shallow cold-snap guard vs deep water buffer', () => {
    const bundle = loadRealBundle();
    const shallow = inferPointMl(
      bundle,
      makeBaseInput({
        favoriteSpecies: ['감성돔'],
        targetDate: new Date(2026, 0, 15, 14, 0, 0),
        actualDepthM: 2.5,
        weather: { ...makeBaseInput().weather, temp: -7.0, apparentTemp: -11.0 },
        marine: { ...makeBaseInput().marine, seaSurfaceTemp: 11.0 },
        coldWater: { sstObsDelta24h: -3.2, sstObsMinusModel: -2.0, ekmanUpwellingIdx48h: 0.2 },
        hydro: { openness1000m: 0.5, harborConstrictionIdx: 0.25, waterExchangeIdx: 0.55, depthM: 2.5, reefCue: 0.4 },
      })
    );
    const deep = inferPointMl(
      bundle,
      makeBaseInput({
        favoriteSpecies: ['감성돔'],
        targetDate: new Date(2026, 0, 15, 14, 0, 0),
        actualDepthM: 12.0,
        weather: { ...makeBaseInput().weather, temp: -7.0, apparentTemp: -11.0 },
        marine: { ...makeBaseInput().marine, seaSurfaceTemp: 11.0 },
        coldWater: { sstObsDelta24h: -3.2, sstObsMinusModel: -2.0, ekmanUpwellingIdx48h: 0.2 },
        hydro: { openness1000m: 0.5, harborConstrictionIdx: 0.25, waterExchangeIdx: 0.55, depthM: 12.0, reefCue: 0.4 },
      })
    );
    expect(shallow.topFactors.some((f) => f.code === 'WINTER_COLD_SNAP')).toBe(true);
    expect(shallow.mlBiteScore).toBeLessThan(deep.mlBiteScore);
  });

  it('applies shallow surf-turbulence guard on long-period high swell', () => {
    const bundle = loadRealBundle();
    const res = inferPointMl(
      bundle,
      makeBaseInput({
        favoriteSpecies: ['광어'],
        actualDepthM: 3.0,
        marine: { ...makeBaseInput().marine, waveHeight: 2.1, wavePeriod: 9.5 },
        hydro: { openness1000m: 0.75, harborConstrictionIdx: 0.15, waterExchangeIdx: 0.75, depthM: 3.0, reefCue: 0.4 },
      })
    );
    expect(res.topFactors.some((f) => f.code === 'SURF_TURBULENCE')).toBe(true);
  });

  it('handles adversarial malformed sensor inputs without NaN/throw', () => {
    const bundle = loadRealBundle();
    const res = inferPointMl(
      bundle,
      makeBaseInput({
        weather: {
          ...makeBaseInput().weather,
          temp: Number.NaN,
          windSpeed: Number.POSITIVE_INFINITY,
          windGust: -10,
          pressureMslHpa: 0,
        },
        marine: {
          seaSurfaceTemp: Number.NaN,
          waveHeight: -3,
          waveDirection: Number.NaN,
          wavePeriod: -2,
          currentVelocity: Number.NaN,
          currentDirection: Number.NaN,
        },
        tide: { ...makeBaseInput().tide, hourlyCurve: [] },
      })
    );
    expect(Number.isFinite(res.mlBiteScore)).toBe(true);
    expect(Number.isFinite(res.mlConditionScore)).toBe(true);
    expect(res.mlBiteScore).toBeGreaterThanOrEqual(0);
    expect(res.mlBiteScore).toBeLessThanOrEqual(100);
    expect(res.hitProbPct).toBeGreaterThanOrEqual(1);
    expect(res.hitProbPct).toBeLessThanOrEqual(99);
  });

  it('matches Python JP regional adapter parity across 400 JP vectors (< 1e-4)', () => {
    const fixturePath = path.resolve(process.cwd(), 'ml/tests/fixtures/ml_parity_jp_400.json');
    const fixture = JSON.parse(fs.readFileSync(fixturePath, 'utf8'));
    const bundle = loadRealBundle();

    expect(fixture.samples).toHaveLength(400);
    let maxDeltaErr = 0;
    let maxProbErr = 0;
    for (const s of fixture.samples) {
      const vec = (s.features as (number | null)[]).map((v) => (v === null ? Number.NaN : v));
      const actual = predictRawFromBundle(bundle, vec, s.region);
      maxDeltaErr = Math.max(maxDeltaErr, Math.abs(actual.deltaBiteRaw - s.expected.deltaBiteRaw));
      maxProbErr = Math.max(maxProbErr, Math.abs(actual.hitProb - s.expected.hitProb));
    }
    expect(maxDeltaErr).toBeLessThan(1e-4);
    expect(maxProbErr).toBeLessThan(1e-4);

    // End-to-end JP point inference applies JP_CENTRAL adapter and avoids KR 우럭
    const jpRes = inferPointMl(
      bundle,
      makeBaseInput({
        spot: {
          ...makeBaseInput().spot,
          lat: 35.65,
          lng: 139.77,
          target_species: ['シーバス (スズキ)', 'マアジ'],
        },
        favoriteSpecies: undefined,
      })
    );
    expect(jpRes.region).toBe('JP_CENTRAL');
    expect(jpRes.selectedSpecies).not.toContain('우럭');
    expect(Number.isFinite(jpRes.mlBiteScore)).toBe(true);
    expect(jpRes.hitProbPct).toBeGreaterThanOrEqual(1);
    expect(jpRes.hitProbPct).toBeLessThanOrEqual(99);
  });
});
