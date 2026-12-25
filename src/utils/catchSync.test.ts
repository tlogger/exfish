import { describe, it, expect, vi, afterEach } from 'vitest';
import * as khoaApi from './khoaApi';
import * as weatherApi from './weatherApi';
import { getMinAllowedCatchDateStr, isWithinAllowedCatchWindow, syncCatchEnvironment } from './catchSync';

describe('catchSync (90-day lookback guard & overseas KHOA isolation)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('allows dates within 90 days and rejects dates older than 90 days', () => {
    const fixedNow = new Date('2026-11-22T12:00:00Z');
    expect(getMinAllowedCatchDateStr(fixedNow)).toBe('2026-08-24');
    expect(isWithinAllowedCatchWindow('2026-11-21', fixedNow)).toBe(true);
    expect(isWithinAllowedCatchWindow('2026-08-25', fixedNow)).toBe(true);
    expect(isWithinAllowedCatchWindow('2026-08-01', fixedNow)).toBe(false);
  });

  it('throws clear error when attempting to sync an older-than-90-day date', async () => {
    await expect(syncCatchEnvironment('2025-01-01', '12:00', 37.25, 126.49)).rejects.toThrow('90일');
  });

  it('skips KHOA waterTemp/wind calls for overseas past-90-day catch restore (Tokyo Bay)', async () => {
    const pastDate = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000);
    const dateStr = `${pastDate.getFullYear()}-${String(pastDate.getMonth() + 1).padStart(2, '0')}-${String(pastDate.getDate()).padStart(2, '0')}`;

    const khoaTempSpy = vi.spyOn(khoaApi, 'fetchKhoaWaterTemp').mockResolvedValue({ wtem: 9.9 } as any);
    const khoaWindSpy = vi.spyOn(khoaApi, 'fetchKhoaWind').mockResolvedValue({ wspd: 9.9, wndrct: 99 } as any);
    vi.spyOn(weatherApi, 'fetchHistoricalWeatherAndMarine').mockResolvedValue({
      temp: 19.5,
      windSpeed: 3.2,
      windDirection: 140,
      waterTemp: 21.4,
      waveHeight: 0.4,
      wavePeriod: 5,
      currentVelocity: 0.3,
      currentDirection: 90,
    });

    const synced = await syncCatchEnvironment(dateStr, '10:00', 35.61, 139.77);
    expect(khoaTempSpy).not.toHaveBeenCalled();
    expect(khoaWindSpy).not.toHaveBeenCalled();
    expect(synced.water_temp).toBe(21.4);
    expect(synced.wind_speed).toBe(3.2);
    expect(synced.source).toBe('PAST_HISTORICAL');
  });
});
