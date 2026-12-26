import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('./khoaCache', () => ({
  getCachedKhoaWind: vi.fn().mockResolvedValue({ wspd: 3.4, wndrct: 180 }),
  getCachedKhoaWaterTemp: vi.fn().mockResolvedValue({ wtem: 16.2 }),
  getCachedKhoaRoms: vi.fn().mockResolvedValue(null),
}));

vi.mock('./nativeBridge', () => ({
  isNativePlatform: vi.fn().mockReturnValue(false),
}));

import {
  fetchBatchEnvironmentSummaries,
  fetchWeatherData,
  fetchMarineData,
  fetchHistoricalWeatherAndMarine,
  formatWindSpeed,
  getOpenMeteoEndpointUrl,
  resetOpenMeteoClientState,
  snapOpenMeteoCoord,
} from './weatherApi';
import { isNativePlatform } from './nativeBridge';

describe('weatherApi Open-Meteo 방어 및 CDN 프록시 라우팅', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    resetOpenMeteoClientState();
    vi.clearAllMocks();
    vi.mocked(isNativePlatform).mockReturnValue(false);
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.unstubAllGlobals();
  });

  it('실패 시 2분 메모리 네거티브 캐시가 동작해 동일 좌표 재요청을 차단한다', async () => {
    const fetchMock = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const first = await fetchWeatherData(34.889, 128.475);
    const second = await fetchWeatherData(34.889, 128.475);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(first.isObserved).toBe(true);
    expect(first.windSpeed).toBe(3.4);
    expect(second.windSpeed).toBe(3.4);
  });

  it('연속 3회 실패 시 forecast 서킷 브레이커가 열려 4번째 좌표부터 fetch를 건너뛰며 marine은 격리된다', async () => {
    const fetchMock = vi.fn().mockImplementation((url: string) => {
      if (url.includes('marine')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              current: {
                wave_height: 0.4,
                wave_direction: 180,
                wave_period: 5,
                ocean_current_velocity: 1.8,
                ocean_current_direction: 90,
                sea_surface_temperature: 17.0,
              },
              hourly: {
                time: ['2026-11-15T00:00'],
                wave_height: [0.4],
                sea_surface_temperature: [17.0],
                ocean_current_velocity: [1.8],
                ocean_current_direction: [90],
              },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          )
        );
      }
      return Promise.reject(new TypeError('Failed to fetch'));
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    await fetchWeatherData(34.10, 128.10);
    await fetchWeatherData(34.20, 128.20);
    await fetchWeatherData(34.30, 128.30);
    // 4번째 다른 좌표는 서킷 오픈으로 즉시 폴백
    await fetchWeatherData(34.40, 128.40);

    const forecastCalls = fetchMock.mock.calls.filter(([u]) => String(u).includes('forecast'));
    expect(forecastCalls).toHaveLength(3);

    // marine 엔드포인트는 서킷이 독립적이므로 정상 호출됨
    const marine = await fetchMarineData(34.40, 128.40);
    expect(marine.waveHeight).toBe(0.4);
    expect(marine.currentVelocity).toBe(0.5); // 1.8 km/h / 3.6 = 0.5 m/s
  });

  it('동시에 10개 좌표를 요청해도 Open-Meteo 동시 요청 수는 최대 4개로 제한된다', async () => {
    let currentActive = 0;
    let maxActive = 0;

    const fetchMock = vi.fn().mockImplementation(async (url: string, init?: RequestInit) => {
      expect(init?.signal).toBeDefined();
      expect(url).toContain('latitude=');
      currentActive++;
      if (currentActive > maxActive) maxActive = currentActive;
      await new Promise((r) => setTimeout(r, 15));
      currentActive--;
      return new Response(
        JSON.stringify({
          current: {
            temperature_2m: 15,
            relative_humidity_2m: 60,
            apparent_temperature: 14,
            weather_code: 0,
            wind_speed_10m: 2.5,
            wind_direction_10m: 270,
            wind_gusts_10m: 4.0,
            surface_pressure: 1015,
          },
          hourly: {
            time: ['2026-11-15T00:00'],
            temperature_2m: [15],
            precipitation_probability: [0],
            weather_code: [0],
            wind_speed_10m: [2.5],
            wind_direction_10m: [270],
            wind_gusts_10m: [4.0],
            surface_pressure: [1015],
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    await Promise.all(
      Array.from({ length: 10 }, (_, idx) => fetchWeatherData(34.0 + idx * 0.1, 128.0 + idx * 0.1))
    );

    expect(fetchMock).toHaveBeenCalledTimes(10);
    expect(maxActive).toBeLessThanOrEqual(4);
  });

  it('웹·네이티브·비브라우저 환경별로 올바른 Open-Meteo 프록시 URL을 선택한다', () => {
    // 비브라우저(Node/Vitest)
    expect(getOpenMeteoEndpointUrl('forecast')).toBe('https://api.open-meteo.com/v1/forecast');
    expect(getOpenMeteoEndpointUrl('marine')).toBe('https://marine-api.open-meteo.com/v1/marine');

    // 브라우저 HTTP 환경
    vi.stubGlobal('window', { location: { protocol: 'https:' } });
    expect(getOpenMeteoEndpointUrl('forecast')).toBe('/api-openmeteo/forecast');
    expect(getOpenMeteoEndpointUrl('marine')).toBe('/api-openmeteo/marine');

    // 네이티브 APK 환경
    vi.mocked(isNativePlatform).mockReturnValue(true);
    expect(getOpenMeteoEndpointUrl('forecast')).toBe('https://exfish.vercel.app/api-openmeteo/forecast');
    expect(getOpenMeteoEndpointUrl('marine')).toBe('https://exfish.vercel.app/api-openmeteo/marine');
  });

  it('snapOpenMeteoCoord는 0.02° 격자로 스냅하고 모든 Open-Meteo 요청에 timezone=auto 및 utcOffsetSeconds를 반영한다', async () => {
    expect(snapOpenMeteoCoord(35.456)).toBe('35.46');
    expect(snapOpenMeteoCoord(139.771)).toBe('139.78');

    const requestedUrls: string[] = [];
    const fetchMock = vi.fn().mockImplementation((url: string) => {
      requestedUrls.push(String(url));
      if (String(url).includes('marine')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              utc_offset_seconds: 32400,
              current: {
                wave_height: 0.5,
                wave_direction: 120,
                wave_period: 6,
                ocean_current_velocity: 1.08,
                ocean_current_direction: 45,
                sea_surface_temperature: 19.2,
              },
              hourly: {
                time: ['2026-11-15T00:00'],
                wave_height: [0.5],
                wave_period: [6],
                sea_surface_temperature: [19.2],
                ocean_current_velocity: [1.08],
                ocean_current_direction: [45],
              },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          )
        );
      }
      return Promise.resolve(
        new Response(
          JSON.stringify({
            utc_offset_seconds: 32400,
            current: {
              temperature_2m: 18,
              relative_humidity_2m: 55,
              apparent_temperature: 17,
              weather_code: 1,
              wind_speed_10m: 3.0,
              wind_direction_10m: 90,
              wind_gusts_10m: 4.5,
              surface_pressure: 1014,
            },
            hourly: {
              time: ['2026-11-15T00:00'],
              temperature_2m: [18],
              precipitation_probability: [10],
              weather_code: [1],
              wind_speed_10m: [3.0],
              wind_direction_10m: [90],
              wind_gusts_10m: [4.5],
              surface_pressure: [1014],
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      );
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const w1 = await fetchWeatherData(35.61, 139.77, { forecastDays: 1 });
    const w4 = await fetchWeatherData(35.61, 139.77);
    const m = await fetchMarineData(35.61, 139.77, { forecastDays: 1 });
    await fetchHistoricalWeatherAndMarine(35.61, 139.77, '2026-11-10', 9);

    expect(w1.utcOffsetSeconds).toBe(32400);
    expect(w4.utcOffsetSeconds).toBe(32400);
    expect(m.utcOffsetSeconds).toBe(32400);

    // 모든 요청에 timezone=auto가 포함되고 Asia%2FSeoul은 절대 포함되지 않아야 함
    expect(requestedUrls.length).toBeGreaterThanOrEqual(5);
    for (const u of requestedUrls) {
      expect(u).toContain('timezone=auto');
      expect(u).not.toContain('Asia%2FSeoul');
    }
    // forecastDays=1과 기본(4일)은 캐시 키가 격리되어 각각 호출됨
    expect(requestedUrls.some((u) => u.includes('forecast_days=1'))).toBe(true);
    expect(requestedUrls.some((u) => u.includes('forecast_days=4'))).toBe(true);

    // mph 단위 포맷 지원
    expect(formatWindSpeed(10, 'mph')).toBe('22.4 mph');
  });

  it('네이티브 환경에서 프록시가 연속 3회 429/5xx 반환 시 5분간 Open-Meteo 직접 호출 폴백 서킷을 활성화한다', async () => {
    vi.mocked(isNativePlatform).mockReturnValue(true);

    const calledUrls: string[] = [];
    const fetchMock = vi.fn().mockImplementation((url: string) => {
      const u = String(url);
      calledUrls.push(u);
      if (u.startsWith('https://exfish.vercel.app/api-openmeteo/')) {
        return Promise.resolve(new Response('Too Many Requests', { status: 429 }));
      }
      return Promise.resolve(
        new Response(
          JSON.stringify({
            utc_offset_seconds: 32400,
            current: {
              temperature_2m: 20,
              relative_humidity_2m: 50,
              apparent_temperature: 19,
              weather_code: 0,
              wind_speed_10m: 2.0,
              wind_direction_10m: 180,
              wind_gusts_10m: 3.0,
              surface_pressure: 1013,
            },
            hourly: {
              time: ['2026-11-15T00:00'],
              temperature_2m: [20],
              precipitation_probability: [0],
              weather_code: [0],
              wind_speed_10m: [2.0],
              wind_direction_10m: [180],
              wind_gusts_10m: [3.0],
              surface_pressure: [1013],
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      );
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    // 3회 프록시 429 누적 (ecmwf_ifs + fallback으로 2회씩 실패 -> 첫 2개 좌표에서 3회 이상 누적)
    await fetchWeatherData(35.10, 139.10);
    await fetchWeatherData(35.20, 139.20);

    // 이후 호출은 프록시를 건너뛰고 Open-Meteo 직접 URL을 호출해야 함
    const res = await fetchWeatherData(35.30, 139.30);
    expect(res.temp).toBe(20);
    expect(calledUrls.some((u) => u.startsWith('https://api.open-meteo.com/v1/forecast'))).toBe(true);
  });

  it('fetchBatchEnvironmentSummaries는 다중 한국 좌표를 단일 배치(forecast+marine)로 수신하고 유속을 m/s로 정규화한다', async () => {
    const fetchMock = vi.fn().mockImplementation((url: string) => {
      if (String(url).includes('marine')) {
        return Promise.resolve(
          new Response(
            JSON.stringify([
              { current: { wave_height: 0.7, wave_direction: 160, wave_period: 6, ocean_current_velocity: 1.8, ocean_current_direction: 90, sea_surface_temperature: 14.5 } },
              { current: { wave_height: 1.1, wave_direction: 210, wave_period: 7, ocean_current_velocity: 3.6, ocean_current_direction: 270, sea_surface_temperature: 11.2 } },
            ]),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          )
        );
      }
      return Promise.resolve(
        new Response(
          JSON.stringify([
            { current: { temperature_2m: 4.2, relative_humidity_2m: 55, apparent_temperature: 1.5, weather_code: 0, wind_speed_10m: 5.5, wind_direction_10m: 315, wind_gusts_10m: 7.2, surface_pressure: 1020 } },
            { current: { temperature_2m: -1.3, relative_humidity_2m: 62, apparent_temperature: -5.0, weather_code: 2, wind_speed_10m: 8.1, wind_direction_10m: 290, wind_gusts_10m: 10.4, surface_pressure: 1018 } },
          ]),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      );
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const batch = await fetchBatchEnvironmentSummaries([
      { gridKey: '35.10_129.04', lat: 35.10, lng: 129.04 },
      { gridKey: '37.46_126.60', lat: 37.46, lng: 126.60 },
    ]);

    expect(fetchMock).toHaveBeenCalledTimes(2); // forecast 1회 + marine 1회
    expect(batch.size).toBe(2);
    const busan = batch.get('35.10_129.04')!;
    const incheon = batch.get('37.46_126.60')!;
    expect(busan.weather.temp).toBe(4.2);
    expect(busan.marine.seaSurfaceTemp).toBe(14.5);
    expect(busan.marine.currentVelocity).toBe(0.5); // 1.8 km/h -> 0.5 m/s
    expect(incheon.weather.temp).toBe(-1.3);
    expect(incheon.marine.seaSurfaceTemp).toBe(11.2);
    expect(incheon.marine.currentVelocity).toBe(1.0); // 3.6 km/h -> 1.0 m/s
  });

  it('브라우저 프록시(/api-openmeteo/forecast)가 타임아웃·네트워크 오류를 던져도 Open-Meteo 직접 URL로 자동 우회해 2m/s 더미 폴백을 방지한다', async () => {
    vi.stubGlobal('window', { location: { protocol: 'https:' } });

    const calledUrls: string[] = [];
    const fetchMock = vi.fn().mockImplementation((url: string) => {
      const u = String(url);
      calledUrls.push(u);
      if (u.startsWith('/api-openmeteo/forecast')) {
        return Promise.reject(new DOMException('The operation was aborted due to timeout', 'TimeoutError'));
      }
      return Promise.resolve(
        new Response(
          JSON.stringify({
            utc_offset_seconds: 32400,
            current: {
              temperature_2m: 0.4,
              relative_humidity_2m: 58,
              apparent_temperature: -5.2,
              weather_code: 2,
              wind_speed_10m: 13.2,
              wind_direction_10m: 310,
              wind_gusts_10m: 17.5,
              surface_pressure: 1018,
            },
            hourly: {
              time: ['2026-12-26T12:00', '2026-12-26T13:00'],
              temperature_2m: [0.4, 0.8],
              precipitation_probability: [10, 10],
              weather_code: [2, 1],
              wind_speed_10m: [13.2, 12.6],
              wind_direction_10m: [310, 315],
              wind_gusts_10m: [17.5, 16.8],
              surface_pressure: [1018, 1018],
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      );
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const res = await fetchWeatherData(34.65597, 129.47447);
    expect(res.windSpeed).toBe(13.2);
    expect(res.hourly.windSpeed).toEqual([13.2, 12.6]);
    expect(calledUrls.some((u) => u.startsWith('/api-openmeteo/forecast'))).toBe(true);
    expect(calledUrls.some((u) => u.startsWith('https://api.open-meteo.com/v1/forecast'))).toBe(true);
  });
});
