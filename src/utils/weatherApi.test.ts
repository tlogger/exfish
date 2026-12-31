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
  computeCumulativePrecip,
  computeDischargeAnomalyRatio,
  computePressureDeltas,
  fetchBatchEnvironmentSummaries,
  fetchWeatherData,
  fetchMarineData,
  fetchRiverDischargeData,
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

describe('weatherApi 기압 변화율·누적 강수·일사량 및 GloFAS 하천 유량 (Phase 0A)', () => {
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

  it('computePressureDeltas는 정상 하락/상승, 인덱스 경계(idx<3), 결측/NaN을 안전하게 처리한다', () => {
    const pressures = [1018, 1017, 1016, 1015, 1013.5, 1012, 1011];
    expect(computePressureDeltas(pressures, 6)).toEqual({ delta3h: -4, delta6h: -7 });
    expect(computePressureDeltas(pressures, 4)).toEqual({ delta3h: -3.5, delta6h: undefined });
    expect(computePressureDeltas(pressures, 2)).toEqual({ delta3h: undefined, delta6h: undefined });

    const withNaN = [1015, Number.NaN, 1014, 1012, 1011];
    expect(computePressureDeltas(withNaN, 4)).toEqual({ delta3h: undefined, delta6h: undefined });
    expect(computePressureDeltas(withNaN, 3)).toEqual({ delta3h: -3, delta6h: undefined });
  });

  it('computeCumulativePrecip은 24h/72h 누적 강수량을 정확히 합산하고 결측/음수를 0으로 방어한다', () => {
    const hourly = Array.from({ length: 80 }, (_, i) => (i >= 56 ? 1.5 : 0.5));
    // idx=79 기준 24h = 56..79 (24개 * 1.5 = 36.0)
    expect(computeCumulativePrecip(hourly, 79, 24)).toBeCloseTo(36.0, 2);
    // idx=79 기준 72h = 8..79 (48*0.5 + 24*1.5 = 24 + 36 = 60.0)
    expect(computeCumulativePrecip(hourly, 79, 72)).toBeCloseTo(60.0, 2);
    // 경계: idx=2, 24h -> 0..2 (3*0.5 = 1.5)
    expect(computeCumulativePrecip(hourly, 2, 24)).toBeCloseTo(1.5, 2);
    expect(computeCumulativePrecip([1, Number.NaN, -2, 3], 3, 24)).toBeCloseTo(4.0, 2);
  });

  it('fetchWeatherData는 pressure_msl, precipitation, cloud_cover, shortwave_radiation 및 파생 필드를 채운다', async () => {
    const hourlyPressure = [1020, 1019, 1018, 1017, 1016, 1014, 1012];
    const hourlyPrecip = [0, 1.0, 2.0, 0.5, 1.5, 0, 3.0];
    const fetchMock = vi.fn().mockImplementation((url: string) => {
      const u = String(url);
      expect(u).toContain('pressure_msl');
      expect(u).toContain('precipitation');
      expect(u).toContain('cloud_cover');
      expect(u).toContain('shortwave_radiation');
      return Promise.resolve(
        new Response(
          JSON.stringify({
            utc_offset_seconds: 32400,
            current: {
              temperature_2m: 16.5,
              relative_humidity_2m: 72,
              apparent_temperature: 15.8,
              weather_code: 61,
              wind_speed_10m: 3.2,
              wind_direction_10m: 200,
              wind_gusts_10m: 5.0,
              surface_pressure: 1012.2,
              pressure_msl: 1012.4,
              precipitation: 3.0,
              cloud_cover: 85,
              shortwave_radiation: 120.5,
            },
            hourly: {
              time: ['2026-12-31T00:00', '2026-12-31T01:00', '2026-12-31T02:00', '2026-12-31T03:00', '2026-12-31T04:00', '2026-12-31T05:00', '2026-12-31T06:00'],
              temperature_2m: [16, 16, 16, 16, 16, 16.2, 16.5],
              apparent_temperature: [15, 15, 15, 15, 15, 15.4, 15.8],
              precipitation_probability: [20, 40, 60, 70, 80, 60, 90],
              weather_code: [3, 61, 61, 51, 61, 3, 63],
              wind_speed_10m: [2, 2.5, 3, 3, 3.2, 3.1, 3.2],
              wind_direction_10m: [180, 185, 190, 195, 200, 200, 200],
              wind_gusts_10m: [3, 4, 4.5, 4.5, 5, 4.8, 5],
              surface_pressure: hourlyPressure,
              pressure_msl: hourlyPressure,
              precipitation: hourlyPrecip,
              cloud_cover: [60, 70, 80, 80, 85, 80, 85],
              shortwave_radiation: [0, 0, 0, 10, 40, 80, 120.5],
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      );
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const res = await fetchWeatherData(35.12, 129.05);
    expect(res.pressureMslHpa).toBeCloseTo(1012.4, 1);
    expect(res.precip1hMm).toBeCloseTo(3.0, 1);
    expect(res.precip24hMm).toBeCloseTo(8.0, 1);
    expect(res.precip72hMm).toBeCloseTo(8.0, 1);
    expect(res.cloudCoverPct).toBe(85);
    expect(res.shortwaveRadWm2).toBeCloseTo(120.5, 1);
    expect(res.hourly.pressureMslHpa).toEqual(hourlyPressure);
    expect(res.hourly.precipitationMm).toEqual(hourlyPrecip);
    expect(res.hourly.cloudCoverPct).toHaveLength(7);
    expect(res.hourly.shortwaveRadWm2).toHaveLength(7);
    expect(res.pressureDelta3h).toBeDefined();
    expect(res.pressureDelta6h).toBeDefined();
  });

  it('fetchRiverDischargeData는 /api-openmeteo/flood를 호출하고 이상 배율 계산, 6h 캐싱, 실패 시 격리 폴백(null)을 보장한다', async () => {
    expect(computeDischargeAnomalyRatio(150, 50)).toBeCloseTo(3.0, 3);
    expect(computeDischargeAnomalyRatio(5, 0)).toBeCloseTo(5.0, 3);

    vi.stubGlobal('window', { location: { protocol: 'https:' } });
    const fetchMock = vi.fn().mockImplementation((url: string) => {
      const u = String(url);
      expect(u).toContain('/api-openmeteo/flood');
      return Promise.resolve(
        new Response(
          JSON.stringify({
            daily: {
              time: ['2026-12-30', '2026-12-31'],
              river_discharge: [80.0, 160.0],
              river_discharge_median: [40.0, 40.0],
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      );
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const first = await fetchRiverDischargeData(35.10, 128.95);
    const second = await fetchRiverDischargeData(35.10, 128.95);
    expect(fetchMock).toHaveBeenCalledTimes(1); // 6h 캐시 적중
    expect(first).not.toBeNull();
    expect(first!.dischargeM3s).toBeCloseTo(160.0, 1);
    expect(first!.baselineMedianM3s).toBeCloseTo(40.0, 1);
    expect(first!.anomalyRatio).toBeCloseTo(4.0, 2);
    expect(second!.anomalyRatio).toBeCloseTo(4.0, 2);

    // 실패 격리 확인: flood 연속 실패가 forecast 서킷 브레이커를 열지 않음
    resetOpenMeteoClientState();
    const mixedFetch = vi.fn().mockImplementation((url: string) => {
      if (String(url).includes('flood')) {
        return Promise.reject(new TypeError('flood down'));
      }
      return Promise.resolve(
        new Response(
          JSON.stringify({
            current: {
              temperature_2m: 12,
              relative_humidity_2m: 50,
              apparent_temperature: 11,
              weather_code: 0,
              wind_speed_10m: 3.0,
              wind_direction_10m: 180,
              wind_gusts_10m: 4.0,
              surface_pressure: 1015,
            },
            hourly: {
              time: ['2026-12-31T00:00'],
              temperature_2m: [12],
              precipitation_probability: [0],
              weather_code: [0],
              wind_speed_10m: [3.0],
              wind_direction_10m: [180],
              wind_gusts_10m: [4.0],
              surface_pressure: [1015],
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      );
    });
    globalThis.fetch = mixedFetch as unknown as typeof fetch;

    expect(await fetchRiverDischargeData(36.0, 126.7)).toBeNull();
    expect(await fetchRiverDischargeData(36.1, 126.8)).toBeNull();
    expect(await fetchRiverDischargeData(36.2, 126.9)).toBeNull();
    expect(await fetchRiverDischargeData(36.3, 127.0)).toBeNull();
    const w = await fetchWeatherData(36.3, 127.0);
    expect(w.windSpeed).toBe(3.0);
  });
});
