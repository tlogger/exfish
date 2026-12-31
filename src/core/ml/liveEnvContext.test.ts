import { describe, it, expect, vi } from 'vitest';
import {
  fetchLiveEstuaryDischarges,
  findNearbyEstuaries,
  resolveColdWaterFromWeather,
} from './liveEnvContext';
import type { MarineData, RiverDischargeData, WeatherData } from '../../types';

function makeWeatherWithWind(speedMs: number, dirFromDeg: number, hours = 48): WeatherData {
  return {
    temp: 26,
    apparentTemp: 27,
    humidity: 70,
    weatherCode: 0,
    weatherText: '맑음',
    windSpeed: speedMs,
    windDirection: dirFromDeg,
    windGust: speedMs + 2,
    hourly: {
      time: Array.from({ length: hours }, (_, i) => `2026-07-15T${String(i % 24).padStart(2, '0')}:00`),
      temp: Array(hours).fill(26),
      windSpeed: Array(hours).fill(speedMs),
      windDirection: Array(hours).fill(dirFromDeg),
      pop: Array(hours).fill(0),
    },
  };
}

function makeMarineWithSstSeries(sstSeries: number[]): MarineData {
  const last = sstSeries[sstSeries.length - 1] ?? 20;
  return {
    seaSurfaceTemp: last,
    waveHeight: 0.5,
    waveDirection: 180,
    wavePeriod: 5,
    currentVelocity: 0.25,
    currentDirection: 0,
    hourly: {
      time: sstSeries.map((_, i) => `2026-07-15T${String(i % 24).padStart(2, '0')}:00`),
      seaSurfaceTemp: sstSeries,
      waveHeight: Array(sstSeries.length).fill(0.5),
      currentVelocity: Array(sstSeries.length).fill(0.25),
      currentDirection: Array(sstSeries.length).fill(0),
    },
  };
}

describe('liveEnvContext (Step 2 TDD)', () => {
  it('computes East Sea upwelling and 24h SST drop under sustained southerly wind', () => {
    const weather = makeWeatherWithWind(8.0, 180, 48); // South wind FROM 180 -> TO 0 (northward along East Sea)
    const sstSeries = Array.from({ length: 25 }, (_, i) => (i < 1 ? 22.0 : 22.0 - (i / 24) * 4.5));
    const marine = makeMarineWithSstSeries(sstSeries);

    const ctx = resolveColdWaterFromWeather('EAST', weather, marine);
    expect(ctx.ekmanUpwellingIdx48h).toBeGreaterThan(1.5);
    expect(ctx.sstObsDelta24h).toBeLessThanOrEqual(-4.0);
  });

  it('returns zero upwelling index for WEST coast or northerly winds', () => {
    const southWind = makeWeatherWithWind(8.0, 180, 48);
    const northWind = makeWeatherWithWind(8.0, 0, 48);
    const flatMarine = makeMarineWithSstSeries(Array(25).fill(21));

    const westCtx = resolveColdWaterFromWeather('WEST', southWind, flatMarine);
    expect(westCtx.ekmanUpwellingIdx48h).toBe(0);
    expect(westCtx.sstObsDelta24h).toBe(0);

    const northCtx = resolveColdWaterFromWeather('EAST', northWind, flatMarine);
    expect(northCtx.ekmanUpwellingIdx48h).toBe(0);
  });

  it('finds nearby estuaries within 10km sorted by distance and returns [] offshore', () => {
    // Near Nakdong estuary (kr_jinhae_nakdong: 35.102, 128.948)
    const near = findNearbyEstuaries(35.105, 128.952, 10_000);
    expect(near.length).toBeGreaterThan(0);
    expect(near[0].id).toBe('kr_jinhae_nakdong');
    if (near.length > 1) {
      expect(near[0].distanceM).toBeLessThanOrEqual(near[1].distanceM);
    }

    // Far offshore in the middle of East Sea
    const offshore = findNearbyEstuaries(37.2, 130.9, 10_000);
    expect(offshore).toEqual([]);
  });

  it('fetches GloFAS discharge for up to 2 estuaries within 10km and 0 calls when offshore', async () => {
    const mockFetch = vi.fn(
      async (lat: number, lng: number, opts?: { baselineFallbackM3s?: number }): Promise<RiverDischargeData> => ({
        lat,
        lng,
        date: '2026-07-15',
        dischargeM3s: (opts?.baselineFallbackM3s ?? 100) * 3.5,
        baselineMedianM3s: opts?.baselineFallbackM3s ?? 100,
        anomalyRatio: 3.5,
      })
    );

    const nearRes = await fetchLiveEstuaryDischarges(35.105, 128.952, { fetchDischargeFn: mockFetch });
    expect(mockFetch.mock.calls.length).toBeGreaterThanOrEqual(1);
    expect(mockFetch.mock.calls.length).toBeLessThanOrEqual(2);
    expect(nearRes.summary).not.toBeNull();
    expect(nearRes.summary?.nearestEstuaryId).toBe('kr_jinhae_nakdong');
    expect(nearRes.summary?.dischargeAnomalyRatio).toBeCloseTo(3.5, 2);
    expect(nearRes.summary?.freshwaterPlumeIdx).toBeGreaterThan(0.3);
    expect(nearRes.dischargeByEstuaryId['kr_jinhae_nakdong']?.anomalyRatio).toBeCloseTo(3.5, 2);

    mockFetch.mockClear();
    const farRes = await fetchLiveEstuaryDischarges(37.2, 130.9, { fetchDischargeFn: mockFetch });
    expect(mockFetch).not.toHaveBeenCalled();
    expect(farRes.summary).toBeNull();
    expect(farRes.dischargeByEstuaryId).toEqual({});
  });
});
