import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { CANONICAL_FEATURE_NAMES, extractSpeciesFeatureVector } from './featureExtractor';
import type { FishingSpot, MarineData, TideDayInfo, WeatherData } from '../../types';

const makeSpot = (lat: number, lng: number): FishingSpot => ({
  id: 'fe-spot',
  user_id: 'u1',
  author_name: 'tester',
  is_public: true,
  name: '동해 포인트',
  spot_type: 'ROCK',
  lat,
  lng,
  directions: '',
  photo_urls: [],
  fishing_methods: ['LURE'],
  target_species: ['무늬오징어'],
  casting_start_deg: 70,
  casting_end_deg: 110,
  created_at: '2026-12-31T00:00:00Z',
});

const weather: WeatherData = {
  temp: 26,
  apparentTemp: 27,
  humidity: 70,
  weatherCode: 0,
  weatherText: '맑음',
  windSpeed: 5.5,
  windDirection: 200,
  windGust: 7.5,
  pressureMslHpa: 1009,
  pressureDelta3h: -1.8,
  pressureDelta6h: -3.1,
  precip24hMm: 0,
  precip72hMm: 4,
  cloudCoverPct: 30,
  hourly: { time: [], temp: [], windSpeed: [], windDirection: [], pop: [] },
};

const marine: MarineData = {
  seaSurfaceTemp: 22.0,
  waveHeight: 0.7,
  waveDirection: 180,
  wavePeriod: 6.0,
  currentVelocity: 0.35,
  currentDirection: 10,
};

const tide: TideDayInfo = {
  lunarDateStr: '',
  mulNumber: 7,
  mulText: '7물',
  highTides: [],
  lowTides: [],
  hourlyCurve: [{ hour: 18, timeStr: '18:00', height: 220, stateText: '들물', normalizedSlope: 0.65 }],
  hourly72Curve: [],
  threeDays: [],
  sunrise: '05:40',
  sunset: '19:10',
  dawn: '05:10',
  dusk: '19:40',
};

describe('featureExtractor (45 canonical features parity)', () => {
  it('defines exactly 45 ordered canonical features matching Python bundle schema if exported', () => {
    expect(CANONICAL_FEATURE_NAMES).toHaveLength(45);
    const gzPath = path.resolve(process.cwd(), 'public/models/exfish-ml-v1.json.gz');
    if (fs.existsSync(gzPath)) {
      const bundle = JSON.parse(zlib.gunzipSync(fs.readFileSync(gzPath)).toString('utf8'));
      expect(Array.from(CANONICAL_FEATURE_NAMES)).toEqual(bundle.featureNames);
    }
  });

  it('produces NaN for omitted optional tackle features and finite values when provided', () => {
    const outMissing = extractSpeciesFeatureVector('무늬오징어', {
      spot: makeSpot(36.85, 129.42),
      weather,
      marine,
      tide,
      targetDate: new Date(2026, 7, 10, 18, 30, 0),
    });
    expect(outMissing.features).toHaveLength(45);
    expect(Number.isNaN(outMissing.features[43])).toBe(true);
    expect(Number.isNaN(outMissing.features[44])).toBe(true);

    const outPresent = extractSpeciesFeatureVector('무늬오징어', {
      spot: makeSpot(36.85, 129.42),
      weather,
      marine,
      tide,
      targetDate: new Date(2026, 7, 10, 18, 30, 0),
      tackle: { fishingMethod: 'LURE', castReachedBottom: true },
    });
    expect(Number.isFinite(outPresent.features[43])).toBe(true);
    expect(outPresent.features[44]).toBe(1);
  });

  it('propagates East Sea summer upwelling cold_water_shock_score > 0.6', () => {
    const res = extractSpeciesFeatureVector('무늬오징어', {
      spot: makeSpot(36.85, 129.42),
      weather,
      marine,
      tide,
      targetDate: new Date(2026, 7, 10, 18, 30, 0),
      coldWater: {
        sstObsDelta24h: -5.2,
        sstObsMinusModel: -3.8,
        ekmanUpwellingIdx48h: 2.8,
      },
    });
    const idx = CANONICAL_FEATURE_NAMES.indexOf('cold_water_shock_score');
    expect(res.features[idx]).toBeGreaterThan(0.6);
    expect(res.coldWater.isColdWaterShock).toBe(true);
  });

  it('sanitizes malformed/NaN/Infinity sensor inputs so required features 0..42 remain finite', () => {
    const res = extractSpeciesFeatureVector('우럭', {
      spot: makeSpot(36.85, 129.42),
      weather: {
        ...weather,
        temp: Number.NaN,
        apparentTemp: Number.POSITIVE_INFINITY,
        windSpeed: Number.POSITIVE_INFINITY,
        windGust: -10,
        windDirection: Number.NaN,
        pressureMslHpa: 0,
        pressureDelta3h: Number.NaN,
        pressureDelta6h: Number.NEGATIVE_INFINITY,
        precip24hMm: -5,
        precip72hMm: Number.NaN,
        cloudCoverPct: 180,
      },
      marine: {
        seaSurfaceTemp: Number.NaN,
        waveHeight: -3,
        waveDirection: Number.NaN,
        wavePeriod: -1,
        currentVelocity: Number.NaN,
        currentDirection: Number.NaN,
      },
      tide: {
        ...tide,
        mulNumber: Number.NaN,
        hourlyCurve: [],
      },
      targetDate: new Date(2026, 7, 10, 18, 30, 0),
    });

    for (let i = 0; i < 43; i++) {
      expect(Number.isFinite(res.features[i]), `col ${i} (${CANONICAL_FEATURE_NAMES[i]}) not finite`).toBe(true);
    }
    // Optional tackle features stay NaN when omitted
    expect(Number.isNaN(res.features[43])).toBe(true);
    expect(Number.isNaN(res.features[44])).toBe(true);
  });

  it('strictly isolates KR vs JP ecology vectors even for identical biological species (Lateolabrax japonicus)', () => {
    const krRes = extractSpeciesFeatureVector('농어', {
      spot: makeSpot(35.10, 129.04), // Busan (KR SOUTH)
      weather,
      marine,
      tide,
      targetDate: new Date(2026, 9, 15, 20, 0, 0),
    });
    const jpRes = extractSpeciesFeatureVector('シーバス (スズキ)', {
      spot: makeSpot(35.65, 139.77), // Tokyo Bay (JP_CENTRAL)
      weather,
      marine,
      tide,
      targetDate: new Date(2026, 9, 15, 20, 0, 0),
    });

    const idxRegion = CANONICAL_FEATURE_NAMES.indexOf('region_id');
    const idxHarbor = CANONICAL_FEATURE_NAMES.indexOf('sp_harbor_tolerance');
    const idxTurbidity = CANONICAL_FEATURE_NAMES.indexOf('sp_turbidity_pref');

    expect(krRes.region).toBe('SOUTH');
    expect(jpRes.region).toBe('JP_CENTRAL');
    expect(krRes.features[idxRegion]).toBe(1);
    expect(jpRes.features[idxRegion]).toBe(5);
    expect(jpRes.features[idxHarbor]).not.toBeCloseTo(krRes.features[idxHarbor], 2);
    expect(jpRes.features[idxTurbidity]).not.toBeCloseTo(krRes.features[idxTurbidity], 2);
  });
});
