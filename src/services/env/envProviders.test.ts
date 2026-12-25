import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import {
  getEnvironmentData,
  getEnvProvider,
  getTideForecast,
  resolveEnvCountry,
} from './index';
import { buildSwtcFromJmaWindow, type JmaTideWindowResponse } from '../../utils/jmaTideParser';
import { calculateTideDay } from '../../utils/tideEngine';
import { fetchMarineData, fetchWeatherData, resetOpenMeteoClientState } from '../../utils/weatherApi';
import { getCachedAppConfig, saveAppConfig } from '../../core/config/appConfigStore';
import jmaFixture from '../../utils/__fixtures__/jma_japan_12ports_21days.json';

function collectTsFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...collectTsFiles(full));
    else if (entry.isFile() && entry.name.endsWith('.ts')) out.push(full);
  }
  return out;
}

describe('Vercel Serverless ESM Safety & Country-Aware Env/Tide Providers', () => {
  const originalConfig = getCachedAppConfig();
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    resetOpenMeteoClientState();
  });

  afterEach(() => {
    saveAppConfig(originalConfig);
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
    resetOpenMeteoClientState();
  });

  it('enforces explicit .js extensions on all relative imports inside api/**/*.ts (prevents Vercel ESM 500 crashes)', () => {
    const apiDir = path.resolve(process.cwd(), 'api');
    const files = collectTsFiles(apiDir);
    expect(files.length).toBeGreaterThan(5);

    const relativeImportRe = /(?:import|export)\s+[^'"]*from\s+['"](\.\.?\/[^'"]+)['"]/g;
    const violations: string[] = [];

    for (const file of files) {
      const src = fs.readFileSync(file, 'utf8');
      let m: RegExpExecArray | null;
      while ((m = relativeImportRe.exec(src)) !== null) {
        const spec = m[1];
        if (!spec.endsWith('.js') && !spec.endsWith('.json')) {
          violations.push(`${path.relative(process.cwd(), file)}: "${spec}"`);
        }
      }
    }

    expect(violations).toEqual([]);
  });

  it('resolves country provider codes from coordinates and respects explicit countryCode override', () => {
    expect(resolveEnvCountry(37.452, 126.592)).toBe('KR'); // Incheon
    expect(resolveEnvCountry(35.649, 139.770)).toBe('JP'); // Tokyo
    expect(resolveEnvCountry(45.408, 141.685)).toBe('JP'); // Wakkanai
    expect(resolveEnvCountry(24.333, 124.155)).toBe('JP'); // Ishigaki
    expect(resolveEnvCountry(37.774, -122.419)).toBe('US'); // San Francisco
    expect(resolveEnvCountry(-33.868, 151.209)).toBe('AU'); // Sydney
    expect(resolveEnvCountry(51.507, -0.127)).toBe('GLOBAL'); // London

    // Explicit override always takes precedence
    expect(resolveEnvCountry(35.649, 139.770, 'GLOBAL')).toBe('GLOBAL');
    expect(resolveEnvCountry(37.452, 126.592, 'JP')).toBe('JP');
    expect(getEnvProvider('KR').countryCode).toBe('KR');
    expect(getEnvProvider('JP').countryCode).toBe('JP');
    expect(getEnvProvider('US').countryCode).toBe('US');
    expect(getEnvProvider('GLOBAL').countryCode).toBe('GLOBAL');
  });

  it('falls back to direct Open-Meteo when web /api-openmeteo proxy returns HTTP 500, preventing identical dummy values across Japan', async () => {
    const origWindow = (globalThis as any).window;
    (globalThis as any).window = {
      location: { protocol: 'https:', host: 'exfish.vercel.app' },
      localStorage: {
        getItem: () => null,
        setItem: () => {},
      },
    };

    try {
      const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        // Simulate Vercel proxy returning 500
        if (url.startsWith('/api-openmeteo/')) {
          return new Response('Internal Server Error', { status: 500, statusText: 'Internal Server Error' });
        }
        // Direct Open-Meteo returns distinct weather/marine values per coordinate
        const isOkinawa = url.includes('latitude=26.');
        if (url.includes('api.open-meteo.com') && !url.includes('marine')) {
          return new Response(
            JSON.stringify({
              utc_offset_seconds: 32400,
              current: {
                temperature_2m: isOkinawa ? 21.3 : 7.4,
                apparent_temperature: isOkinawa ? 20.5 : 5.1,
                relative_humidity_2m: 62,
                weather_code: 1,
                wind_speed_10m: isOkinawa ? 6.2 : 3.1,
                wind_direction_10m: isOkinawa ? 45 : 320,
                wind_gusts_10m: isOkinawa ? 9.0 : 5.0,
                surface_pressure: 1018,
              },
              hourly: {
                time: ['2026-12-26T00:00'],
                temperature_2m: [isOkinawa ? 21.3 : 7.4],
                wind_speed_10m: [isOkinawa ? 6.2 : 3.1],
                wind_direction_10m: [isOkinawa ? 45 : 320],
                wind_gusts_10m: [isOkinawa ? 9.0 : 5.0],
                precipitation_probability: [10],
                weather_code: [1],
              },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        return new Response(
          JSON.stringify({
            utc_offset_seconds: 32400,
            current: {
              wave_height: isOkinawa ? 1.8 : 0.4,
              wave_direction: 90,
              wave_period: 8,
              ocean_current_velocity: 1.8,
              ocean_current_direction: 120,
              sea_surface_temperature: isOkinawa ? 23.1 : 14.2,
            },
            hourly: {
              time: ['2026-12-26T00:00'],
              wave_height: [isOkinawa ? 1.8 : 0.4],
              wave_period: [8],
              sea_surface_temperature: [isOkinawa ? 23.1 : 14.2],
              ocean_current_velocity: [1.8],
              ocean_current_direction: [120],
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      });

      globalThis.fetch = fetchMock as any;

      const tokyoWeather = await fetchWeatherData(35.649, 139.770, { forecastDays: 1 });
      const okinawaWeather = await fetchWeatherData(26.214, 127.668, { forecastDays: 1 });
      const tokyoMarine = await fetchMarineData(35.649, 139.770, { forecastDays: 1 });
      const okinawaMarine = await fetchMarineData(26.214, 127.668, { forecastDays: 1 });

      // Must NOT fall back to identical dummy 18.5°C / 17.4°C
      expect(tokyoWeather.temp).toBe(7.4);
      expect(okinawaWeather.temp).toBe(21.3);
      expect(tokyoWeather.temp).not.toBe(okinawaWeather.temp);

      expect(tokyoMarine.seaSurfaceTemp).toBe(14.2);
      expect(okinawaMarine.seaSurfaceTemp).toBe(23.1);
      expect(tokyoMarine.waveHeight).not.toBe(okinawaMarine.waveHeight);
    } finally {
      (globalThis as any).window = origWindow;
    }
  });

  it('reconstructs exact 0-minute / 0-cm official JMA tide extremes via buildSwtcFromJmaWindow & jpEnvProvider (including year boundary 12/31 -> 1/1)', async () => {
    saveAppConfig({ ...originalConfig, uiLocale: 'ja' });

    const tokyo = jmaFixture.ports.find((p) => p.code === 'TK')!;
    // Pick 2026-12-31 (index 15) so window spans 2026-12-30, 2026-12-31, 2027-01-01, 2027-01-02 (year crossing!)
    const windowPayload: JmaTideWindowResponse = {
      stationCode: 'TK',
      baseDateStr: '2026-12-31',
      days: tokyo.days.slice(14, 18),
    };

    const swtc = buildSwtcFromJmaWindow(windowPayload);
    expect(swtc).not.toBeNull();

    const date = new Date(2026, 11, 31, 12, 0, 0);
    const tide = calculateTideDay(tokyo.lat, tokyo.lng, date, { swtcWeekly: swtc });

    // Exact 0-min / 0-cm match with JMA official Tokyo highs & lows on 2026-12-31
    expect(tide.highTides.map((h) => ({ time: h.time, height: h.height }))).toEqual(
      tokyo.days[15].highs.map((h) => ({ time: h.time, height: h.height }))
    );
    expect(tide.lowTides.map((l) => ({ time: l.time, height: l.height }))).toEqual(
      tokyo.days[15].lows.map((l) => ({ time: l.time, height: l.height }))
    );
    // Japanese 5-stage 潮回り (never Korean)
    expect(tide.mulText).toBe('小潮');
    expect(tide.threeDays[1].mulText).toBe('小潮'); // 2027-01-01
    expect(tide.threeDays[2].mulText).toBe('長潮'); // 2027-01-02

    // Also verify end-to-end getTideForecast(..., { countryCode: 'JP' }) picks JMA_OFFICIAL
    globalThis.fetch = vi.fn(async () => {
      return new Response(JSON.stringify(windowPayload), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as any;

    const forecast = await getTideForecast(tokyo.lat, tokyo.lng, date, { countryCode: 'JP' });
    expect(forecast.source).toBe('JMA_OFFICIAL');
    expect(forecast.station.code).toBe('JMA_TK');
    expect(forecast.mulText).toBe('小潮');
    expect(forecast.events.filter((e) => e.type === 'HIGH').map((e) => e.time)).toEqual(
      tokyo.days[15].highs.map((h) => h.time)
    );
  });

  it('routes getEnvironmentData by explicit countryCode and returns provider metadata', async () => {
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/forecast') || (url.includes('forecast') && !url.includes('marine'))) {
        return new Response(
          JSON.stringify({
            utc_offset_seconds: 32400,
            current: {
              temperature_2m: 11.2,
              apparent_temperature: 9.8,
              relative_humidity_2m: 58,
              weather_code: 0,
              wind_speed_10m: 4.4,
              wind_direction_10m: 270,
              wind_gusts_10m: 6.1,
              surface_pressure: 1015,
            },
            hourly: {
              time: ['2026-12-26T00:00'],
              temperature_2m: [11.2],
              wind_speed_10m: [4.4],
              wind_direction_10m: [270],
              wind_gusts_10m: [6.1],
              precipitation_probability: [0],
              weather_code: [0],
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(
        JSON.stringify({
          utc_offset_seconds: 32400,
          current: {
            wave_height: 0.7,
            wave_direction: 160,
            wave_period: 6,
            ocean_current_velocity: 1.44,
            ocean_current_direction: 90,
            sea_surface_temperature: 15.5,
          },
          hourly: {
            time: ['2026-12-26T00:00'],
            wave_height: [0.7],
            wave_period: [6],
            sea_surface_temperature: [15.5],
            ocean_current_velocity: [1.44],
            ocean_current_direction: [90],
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as any;

    const envJp = await getEnvironmentData(35.649, 139.770, { countryCode: 'JP', forecastDays: 1 });
    expect(envJp.providerCountry).toBe('JP');
    expect(envJp.sources.weather).toBe('OPENMETEO_ECMWF_IFS');
    expect(envJp.weather.temp).toBe(11.2);
    expect(envJp.marine.seaSurfaceTemp).toBe(15.5);
  });
});
