import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  computeColdWaterStress,
  computeEkmanUpwelling48h,
  fetchNifsRisaWaterTemp,
} from './upwellingApi';

describe('upwellingApi (East Sea summer cold-water upwelling & NIFS RISA)', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('computeEkmanUpwelling48h: sustained southerly wind along East Sea coast gives strong positive index & WARNING', () => {
    // East Sea coast orientation = 0° (north-south line; water to east)
    // Southerly wind = FROM 180° (blows toward north, parallel to coast -> offshore Ekman transport)
    const speeds = Array(48).fill(8);
    const dirs = Array(48).fill(180);
    const res = computeEkmanUpwelling48h(speeds, dirs, 0);
    expect(res.upwellingIndex48h).toBeGreaterThan(2.5);
    expect(res.riskLevel).toBe('WARNING');

    // Northerly wind = FROM 0° (blows toward south -> downwelling, no upwelling index)
    const northRes = computeEkmanUpwelling48h(speeds, Array(48).fill(0), 0);
    expect(northRes.upwellingIndex48h).toBe(0);
    expect(northRes.riskLevel).toBe('NONE');

    // Monotonicity with wind speed
    const gentleRes = computeEkmanUpwelling48h(Array(48).fill(4), dirs, 0);
    const strongRes = computeEkmanUpwelling48h(Array(48).fill(10), dirs, 0);
    expect(strongRes.upwellingIndex48h).toBeGreaterThan(gentleRes.upwellingIndex48h);
    expect(strongRes.upwellingIndex48h).toBeGreaterThan(res.upwellingIndex48h);
  });

  it('computeColdWaterStress: triggers shock in East Sea summer with -4.5°C 24h drop and avoids false alarms in winter/other regions', () => {
    const shock = computeColdWaterStress({
      region: 'EAST',
      month: 7,
      sstObsDelta24h: -4.5,
      sstObsMinusModel: -1.0,
      ekmanUpwellingIndex48h: 1.5,
    });
    expect(shock.isColdWaterShock).toBe(true);
    expect(shock.bitePenaltyMultiplier).toBeLessThanOrEqual(0.45);
    expect(shock.thermalShockScore).toBeGreaterThanOrEqual(0.6);

    // Winter East Sea small drop -> no shock
    const winter = computeColdWaterStress({
      region: 'EAST',
      month: 1,
      sstObsDelta24h: -1.2,
      sstObsMinusModel: -0.3,
      ekmanUpwellingIndex48h: 0,
    });
    expect(winter.isColdWaterShock).toBe(false);
    expect(winter.bitePenaltyMultiplier).toBeGreaterThan(0.9);

    // Non-East-Sea small fluctuation -> no shock
    const west = computeColdWaterStress({
      region: 'WEST',
      month: 7,
      sstObsDelta24h: -1.5,
      sstObsMinusModel: -0.5,
      ekmanUpwellingIndex48h: 0,
    });
    expect(west.isColdWaterShock).toBe(false);
    expect(west.bitePenaltyMultiplier).toBeGreaterThan(0.9);

    // Large negative obs-minus-model anomaly boosts thermalShockScore
    const baseAnomaly = computeColdWaterStress({
      region: 'EAST',
      month: 8,
      sstObsDelta24h: -2.0,
      sstObsMinusModel: 0,
      ekmanUpwellingIndex48h: 1.0,
    });
    const largeAnomaly = computeColdWaterStress({
      region: 'EAST',
      month: 8,
      sstObsDelta24h: -2.0,
      sstObsMinusModel: -4.0,
      ekmanUpwellingIndex48h: 1.0,
    });
    expect(largeAnomaly.thermalShockScore).toBeGreaterThan(baseAnomaly.thermalShockScore);
  });

  it('fetchNifsRisaWaterTemp: proxies via /api-khoa/1520635/ and degrades safely to null on error', async () => {
    vi.stubGlobal('window', { location: { protocol: 'https:' } });
    const fetchMock = vi.fn().mockImplementation((url: string) => {
      const u = String(url);
      expect(u).toContain('/api-khoa/1520635/');
      return Promise.resolve(
        new Response(
          JSON.stringify({
            response: {
              body: {
                items: {
                  item: [
                    {
                      sta_cde: 'RISA001',
                      sta_nam_kor: '양양',
                      wtr_tmp: '14.2',
                      sal: '33.8',
                      dox: '8.1',
                      obs_dtm: '2026-07-20 12:00:00',
                      layer_code: '01',
                    },
                  ],
                },
              },
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      );
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const obs = await fetchNifsRisaWaterTemp('RISA001');
    expect(obs).not.toBeNull();
    expect(obs!.stationCode).toBe('RISA001');
    expect(obs!.stationName).toBe('양양');
    expect(obs!.surfaceTempC).toBeCloseTo(14.2, 1);
    expect(obs!.salinityPsu).toBeCloseTo(33.8, 1);
    expect(obs!.dissolvedOxygenMgL).toBeCloseTo(8.1, 1);

    // HTTP failure -> null
    globalThis.fetch = vi.fn().mockResolvedValue(new Response('err', { status: 502 })) as unknown as typeof fetch;
    expect(await fetchNifsRisaWaterTemp('RISA002')).toBeNull();

    // Network failure -> null
    globalThis.fetch = vi.fn().mockRejectedValue(new TypeError('offline')) as unknown as typeof fetch;
    expect(await fetchNifsRisaWaterTemp('RISA003')).toBeNull();
  });
});
