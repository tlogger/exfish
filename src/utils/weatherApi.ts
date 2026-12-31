import { MarineData, RiverDischargeData, WeatherData } from '../types';
import { findNearestKhoaStation, isOverseasCoordinate } from './tideService';
import { getCachedKhoaRoms, getCachedKhoaWind, getCachedKhoaWaterTemp } from './khoaCache';
import { isNativePlatform } from './nativeBridge';
import { getCachedAppConfig } from '../core/config/appConfigStore';
import type { DirectionConvention, UiLocale } from '../core/config/countryManifest';
import {
  formatCompass16,
  formatCurrentDirectionSi,
  formatCurrentSi,
  formatWindDirectionSi,
  formatWindSi,
} from '../core/units/siBoundary';

function activeLocale(locale?: UiLocale): UiLocale {
  return locale ?? getCachedAppConfig().uiLocale ?? 'ko';
}

/** WMO Weather Code를 국가/언어별 텍스트 및 이모지로 변환 */
export function getWeatherText(code: number, locale?: UiLocale): string {
  const loc = activeLocale(locale);
  const map: Record<UiLocale, Record<number, string> & { def: string }> = {
    ko: {
      0: '맑음 ☀️', 1: '대체로 맑음 🌤️', 2: '구름 조금 ⛅', 3: '흐림 ☁️',
      45: '안개 🌫️', 48: '안개 🌫️',
      51: '이슬비 🌧️', 53: '이슬비 🌧️', 55: '이슬비 🌧️',
      61: '비 🌧️', 63: '비 🌧️', 65: '비 🌧️',
      71: '눈 ❄️', 73: '눈 ❄️', 75: '눈 ❄️',
      80: '소나기 🌦️', 81: '소나기 🌦️', 82: '소나기 🌦️',
      95: '뇌우 ⛈️', def: '보통 🌤️',
    },
    ja: {
      0: '快晴 ☀️', 1: '晴れ 🌤️', 2: '薄曇り ⛅', 3: '曇り ☁️',
      45: '霧 🌫️', 48: '霧 🌫️',
      51: '霧雨 🌧️', 53: '霧雨 🌧️', 55: '霧雨 🌧️',
      61: '雨 🌧️', 63: '雨 🌧️', 65: '大雨 🌧️',
      71: '雪 ❄️', 73: '雪 ❄️', 75: '雪 ❄️',
      80: 'にわか雨 🌦️', 81: 'にわか雨 🌦️', 82: '強い雨 🌦️',
      95: '雷雨 ⛈️', def: '晴れ 🌤️',
    },
    en: {
      0: 'Clear ☀️', 1: 'Mostly Clear 🌤️', 2: 'Partly Cloudy ⛅', 3: 'Overcast ☁️',
      45: 'Fog 🌫️', 48: 'Fog 🌫️',
      51: 'Drizzle 🌧️', 53: 'Drizzle 🌧️', 55: 'Drizzle 🌧️',
      61: 'Rain 🌧️', 63: 'Rain 🌧️', 65: 'Heavy Rain 🌧️',
      71: 'Snow ❄️', 73: 'Snow ❄️', 75: 'Snow ❄️',
      80: 'Showers 🌦️', 81: 'Showers 🌦️', 82: 'Heavy Showers 🌦️',
      95: 'Thunderstorm ⛈️', def: 'Fair 🌤️',
    },
  };
  return map[loc][code] ?? map[loc].def;
}

/** 0-360° 방위각을 16방위 다국어 텍스트로 변환 */
export function getCompassDirection(deg: number, locale?: UiLocale): string {
  return formatCompass16(deg, activeLocale(locale));
}

/** 다국어 풍향 표기 (활성 국가/사용자의 풍향 관행 'from' | 'to' 반영 — 내부 입력은 항상 SI FROM 각도) */
export function getWindDirectionKor(
  deg: number,
  locale?: UiLocale,
  convention?: DirectionConvention
): string {
  return formatWindDirectionSi(deg, activeLocale(locale), convention);
}

/** 풍향 각도(From)로부터 실제 바람이 불어가는 이동 방향(From -> To) 설명 반환 */
export function getWindFlowDescKor(deg: number, locale?: UiLocale): string {
  const loc = activeLocale(locale);
  const dirs8: Record<UiLocale, string[]> = {
    ko: ['북', '북동', '동', '남동', '남', '남서', '서', '북서'],
    ja: ['北', '北東', '東', '南東', '南', '南西', '西', '北西'],
    en: ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'],
  };
  const normFrom = ((Number(deg) || 0) % 360 + 360) % 360;
  const normTo = (normFrom + 180) % 360;
  return `${dirs8[loc][Math.round(normFrom / 45) % 8]}→${dirs8[loc][Math.round(normTo / 45) % 8]}`;
}

/** 조류·해류 유향 다국어 표기 (활성 국가/사용자의 조류 방향 관행 'to' | 'from' 반영 — 내부 입력은 항상 SI TO 각도) */
export function getCurrentDirectionKor(
  deg: number,
  locale?: UiLocale,
  convention?: DirectionConvention
): string {
  return formatCurrentDirectionSi(deg, activeLocale(locale), convention);
}

interface CachedItem<T> {
  data: T;
  expireAt: number;
}

const memoryWeatherCache = new Map<string, CachedItem<WeatherData>>();
const inFlightWeatherRequests = new Map<string, Promise<WeatherData>>();

const memoryMarineCache = new Map<string, CachedItem<MarineData>>();
const inFlightMarineRequests = new Map<string, Promise<MarineData>>();

const memoryFloodCache = new Map<string, CachedItem<RiverDischargeData>>();
const inFlightFloodRequests = new Map<string, Promise<RiverDischargeData | null>>();

const WEATHER_CACHE_TTL_MS = 15 * 60 * 1000; // 15분 캐시
const FLOOD_CACHE_TTL_MS = 6 * 60 * 60 * 1000; // 6시간 캐시 (일일 유량)
const OPEN_METEO_TIMEOUT_MS = 8500; // Vercel 프록시 업스트림 타임아웃(7000ms)보다 여유 확보
const OPEN_METEO_FAILURE_CACHE_MS = 15 * 1000; // 실패 시 15초 단기 네거티브 캐시 (2분간 2m/s 고착 방지)
const OPEN_METEO_CIRCUIT_THRESHOLD = 3; // 연속 3회 실패 시 서킷 오픈
const OPEN_METEO_CIRCUIT_OPEN_MS = 30 * 1000; // 서킷 오픈 유지 30초 (장기 2m/s 고착 방지)
const OPEN_METEO_PROXY_FALLBACK_OPEN_MS = 5 * 60 * 1000; // 프록시 429/5xx/타임아웃 시 5분 직접 호출 폴백
const MAX_CONCURRENT_OPEN_METEO = 4;

type OpenMeteoEndpoint = 'forecast' | 'marine' | 'flood';

const circuitState: Record<OpenMeteoEndpoint, { failures: number; openUntil: number }> = {
  forecast: { failures: 0, openUntil: 0 },
  marine: { failures: 0, openUntil: 0 },
  flood: { failures: 0, openUntil: 0 },
};

const proxyDirectFallbackState: Record<OpenMeteoEndpoint, { failures: number; openUntil: number }> = {
  forecast: { failures: 0, openUntil: 0 },
  marine: { failures: 0, openUntil: 0 },
  flood: { failures: 0, openUntil: 0 },
};

function isCommercialOpenMeteoEnabled(): boolean {
  try {
    return (import.meta as any)?.env?.VITE_OPEN_METEO_COMMERCIAL === 'true';
  } catch {
    return false;
  }
}

function getDirectOpenMeteoEndpointUrl(endpoint: OpenMeteoEndpoint): string {
  if (endpoint === 'marine') return 'https://marine-api.open-meteo.com/v1/marine';
  if (endpoint === 'flood') return 'https://flood-api.open-meteo.com/v1/flood';
  return 'https://api.open-meteo.com/v1/forecast';
}

let activeOpenMeteoRequests = 0;
const openMeteoQueue: Array<() => void> = [];

async function runWithOpenMeteoLimit<T>(task: () => Promise<T>): Promise<T> {
  if (activeOpenMeteoRequests >= MAX_CONCURRENT_OPEN_METEO) {
    await new Promise<void>((resolve) => openMeteoQueue.push(resolve));
  }
  activeOpenMeteoRequests++;
  try {
    return await task();
  } finally {
    activeOpenMeteoRequests--;
    const next = openMeteoQueue.shift();
    if (next) next();
  }
}

/** 웹은 /api-openmeteo, 네이티브 APK는 Vercel CDN 프록시 절대 URL 사용. 429/5xx 장애 시 웹·네이티브 모두 Open-Meteo 직접 호출로 자동 우회 */
export function getOpenMeteoEndpointUrl(endpoint: OpenMeteoEndpoint): string {
  const proxyFallbackOpen =
    !isCommercialOpenMeteoEnabled() &&
    proxyDirectFallbackState[endpoint].openUntil > Date.now();

  if (isNativePlatform()) {
    if (proxyFallbackOpen) {
      return getDirectOpenMeteoEndpointUrl(endpoint);
    }
    return `https://exfish.vercel.app/api-openmeteo/${endpoint}`;
  }
  if (
    typeof window !== 'undefined' &&
    window.location &&
    window.location.protocol &&
    window.location.protocol.startsWith('http')
  ) {
    if (proxyFallbackOpen) {
      return getDirectOpenMeteoEndpointUrl(endpoint);
    }
    return `/api-openmeteo/${endpoint}`;
  }
  return getDirectOpenMeteoEndpointUrl(endpoint);
}

export function snapOpenMeteoCoord(value: number): string {
  return (Math.round(value * 50) / 50).toFixed(2); // 0.02°(~2.2km) 격자 스냅으로 CDN 캐시 적중률 향상
}

function createTimeoutSignal(ms: number): AbortSignal | undefined {
  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
    return AbortSignal.timeout(ms);
  }
  return undefined;
}

async function fetchOpenMeteoWithGuard(endpoint: OpenMeteoEndpoint, url: string): Promise<Response> {
  const isProxyUrl = url.includes('/api-openmeteo/');
  const proxyFb = proxyDirectFallbackState[endpoint];
  const st = circuitState[endpoint];
  if (st.openUntil > Date.now()) {
    // 프록시 429/5xx 폴백이 열린 상태라면 직접 호출로 우회 허용 (웹/네이티브 공통)
    if (!(!isCommercialOpenMeteoEnabled() && proxyFb.openUntil > Date.now() && !isProxyUrl)) {
      throw new Error(`Open-Meteo ${endpoint} circuit open`);
    }
  }

  return runWithOpenMeteoLimit(async () => {
    try {
      const signal = createTimeoutSignal(OPEN_METEO_TIMEOUT_MS);
      const res = await fetch(url, signal ? { signal } : undefined);
      if (res.ok) {
        st.failures = 0;
        st.openUntil = 0;
        if (isProxyUrl) {
          proxyFb.failures = 0;
          proxyFb.openUntil = 0;
        }
      } else if (res.status === 429 || res.status >= 500 || (isProxyUrl && (res.status === 400 || res.status === 404))) {
        if (isProxyUrl && !isCommercialOpenMeteoEnabled()) {
          proxyFb.failures++;
          // 웹/네이티브 프록시 5xx/429 시 즉시 직접 Open-Meteo 1회 우회 시도 + 연속 실패 시 5분간 직접 호출 유지
          if (proxyFb.failures >= OPEN_METEO_CIRCUIT_THRESHOLD) {
            proxyFb.openUntil = Date.now() + OPEN_METEO_PROXY_FALLBACK_OPEN_MS;
            st.failures = 0;
            st.openUntil = 0;
          }
          const qIdx = url.indexOf('?');
          if (qIdx >= 0) {
            const directUrl = `${getDirectOpenMeteoEndpointUrl(endpoint)}${url.slice(qIdx)}`;
            try {
              const directSignal = createTimeoutSignal(OPEN_METEO_TIMEOUT_MS);
              const directRes = await fetch(directUrl, directSignal ? { signal: directSignal } : undefined);
              if (directRes.ok) {
                proxyFb.openUntil = Date.now() + OPEN_METEO_PROXY_FALLBACK_OPEN_MS;
                st.failures = 0;
                st.openUntil = 0;
                return directRes;
              }
            } catch {}
          }
        } else {
          st.failures++;
          if (st.failures >= OPEN_METEO_CIRCUIT_THRESHOLD) {
            st.openUntil = Date.now() + OPEN_METEO_CIRCUIT_OPEN_MS;
          }
        }
      }
      return res;
    } catch (err) {
      // 프록시 타임아웃·네트워크 오류 시에도 Open-Meteo 직접 URL로 1회 자동 우회 (지도 바람 레이어와 동일 탄력성)
      if (isProxyUrl && !isCommercialOpenMeteoEnabled()) {
        proxyFb.failures++;
        if (proxyFb.failures >= OPEN_METEO_CIRCUIT_THRESHOLD) {
          proxyFb.openUntil = Date.now() + OPEN_METEO_PROXY_FALLBACK_OPEN_MS;
        }
        const qIdx = url.indexOf('?');
        if (qIdx >= 0) {
          const directUrl = `${getDirectOpenMeteoEndpointUrl(endpoint)}${url.slice(qIdx)}`;
          try {
            const directSignal = createTimeoutSignal(OPEN_METEO_TIMEOUT_MS);
            const directRes = await fetch(directUrl, directSignal ? { signal: directSignal } : undefined);
            if (directRes.ok) {
              proxyFb.openUntil = Date.now() + OPEN_METEO_PROXY_FALLBACK_OPEN_MS;
              st.failures = 0;
              st.openUntil = 0;
              return directRes;
            }
          } catch {}
        }
      }
      st.failures++;
      if (st.failures >= OPEN_METEO_CIRCUIT_THRESHOLD) {
        st.openUntil = Date.now() + OPEN_METEO_CIRCUIT_OPEN_MS;
      }
      throw err;
    }
  });
}

/** 테스트 격리를 위한 Open-Meteo 캐시 및 서킷 브레이커 초기화 */
export function resetOpenMeteoClientState(): void {
  memoryWeatherCache.clear();
  memoryMarineCache.clear();
  memoryFloodCache.clear();
  inFlightWeatherRequests.clear();
  inFlightMarineRequests.clear();
  inFlightFloodRequests.clear();
  circuitState.forecast = { failures: 0, openUntil: 0 };
  circuitState.marine = { failures: 0, openUntil: 0 };
  circuitState.flood = { failures: 0, openUntil: 0 };
  proxyDirectFallbackState.forecast = { failures: 0, openUntil: 0 };
  proxyDirectFallbackState.marine = { failures: 0, openUntil: 0 };
  proxyDirectFallbackState.flood = { failures: 0, openUntil: 0 };
}

/** 시간별 해면기압 배열로부터 3시간/6시간 기압 변화량(hPa) 계산 */
export function computePressureDeltas(
  hourlyPressure: Array<number | null | undefined> | undefined,
  idx: number
): { delta3h?: number; delta6h?: number } {
  if (!Array.isArray(hourlyPressure) || idx < 0 || idx >= hourlyPressure.length) {
    return {};
  }
  const cur = hourlyPressure[idx];
  if (typeof cur !== 'number' || !Number.isFinite(cur)) {
    return {};
  }
  const calc = (lag: number): number | undefined => {
    const prevIdx = idx - lag;
    if (prevIdx < 0) return undefined;
    const prev = hourlyPressure[prevIdx];
    if (typeof prev !== 'number' || !Number.isFinite(prev)) return undefined;
    return Math.round((cur - prev) * 100) / 100;
  };
  return {
    delta3h: calc(3),
    delta6h: calc(6),
  };
}

/** 시간별 강수량 배열로부터 지정 윈도우(예: 24h, 72h) 누적 강수량(mm) 계산 */
export function computeCumulativePrecip(
  hourlyPrecip: Array<number | null | undefined> | undefined,
  idx: number,
  windowHours: number
): number {
  if (!Array.isArray(hourlyPrecip) || hourlyPrecip.length === 0 || windowHours <= 0 || idx < 0) {
    return 0;
  }
  const end = Math.min(idx, hourlyPrecip.length - 1);
  const start = Math.max(0, end - windowHours + 1);
  let sum = 0;
  for (let i = start; i <= end; i++) {
    const v = hourlyPrecip[i];
    if (typeof v === 'number' && Number.isFinite(v) && v > 0) {
      sum += v;
    }
  }
  return Math.round(sum * 100) / 100;
}

/** 평수량 대비 방류 이상 배율 (R_Q = Q / max(1, Q_base)) */
export function computeDischargeAnomalyRatio(dischargeM3s: number, baselineMedianM3s: number): number {
  const q = Number.isFinite(dischargeM3s) && dischargeM3s > 0 ? dischargeM3s : 0;
  const base = Number.isFinite(baselineMedianM3s) && baselineMedianM3s > 1 ? baselineMedianM3s : 1;
  return Math.round((q / base) * 1000) / 1000;
}

export interface OpenMeteoFetchOptions {
  forecastDays?: number;
}

/** Open-Meteo Weather Forecast API (Windy.com과 100% 동일한 ECMWF IFS HRES 9km 고해상도 모델 `ecmwf_ifs`) 호출 (15분 캐시 적용) */
export async function fetchWeatherData(
  lat: number,
  lng: number,
  options?: OpenMeteoFetchOptions
): Promise<WeatherData> {
  const forecastDays = Math.max(1, Math.min(7, Math.round(options?.forecastDays ?? 4)));
  const maxHours = forecastDays * 24;
  // 해안선/방조제 좌표가 내륙 격자로 밀리지 않도록 0.01°(약 1km) 정밀도 유지
  const gridLat = Math.round(lat * 100) / 100;
  const gridLng = Math.round(lng * 100) / 100;
  const daysSuffix = forecastDays === 4 ? '' : `_d${forecastDays}`;
  const cacheKey = `exfish_weather_v4_${gridLat.toFixed(2)}_${gridLng.toFixed(2)}${daysSuffix}`;

  // 1. 메모리 캐시 검사 (weatherText는 현재 활성 언어로 항상 동적 변환)
  const mem = memoryWeatherCache.get(cacheKey);
  if (mem && mem.expireAt > Date.now()) {
    return { ...mem.data, weatherText: getWeatherText(mem.data.weatherCode) };
  }

  // 2. LocalStorage 캐시 검사
  if (typeof window !== 'undefined') {
    try {
      const raw = localStorage.getItem(cacheKey);
      if (raw) {
        const item: CachedItem<WeatherData> = JSON.parse(raw);
        if (item && item.expireAt > Date.now()) {
          memoryWeatherCache.set(cacheKey, item);
          return { ...item.data, weatherText: getWeatherText(item.data.weatherCode) };
        }
      }
    } catch {}
  }

  // 3. In-flight 요청 중복 방지 (동시 다발적 동일 좌표 쿼리 병합)
  if (inFlightWeatherRequests.has(cacheKey)) {
    return inFlightWeatherRequests.get(cacheKey)!;
  }

  const reqPromise = (async () => {
    // Windy.com 기본 모델과 100% 동일한 ECMWF IFS HRES 9km (`models=ecmwf_ifs`) 지정
    // (기존 `ecmwf_ifs025`는 0.25°=28km 저해상도 격자였으며, KHOA 내항 관측소 덮어쓰기로 인해 현장/Windy와 괴리 발생)
    const baseUrl = getOpenMeteoEndpointUrl('forecast');
    const qLat = snapOpenMeteoCoord(lat);
    const qLng = snapOpenMeteoCoord(lng);
    const currentFields = 'temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m,wind_direction_10m,wind_gusts_10m,surface_pressure,pressure_msl,precipitation,cloud_cover,shortwave_radiation';
    const hourlyFields = 'temperature_2m,apparent_temperature,precipitation_probability,precipitation,weather_code,wind_speed_10m,wind_direction_10m,wind_gusts_10m,surface_pressure,pressure_msl,cloud_cover,shortwave_radiation';
    const url = `${baseUrl}?latitude=${qLat}&longitude=${qLng}&current=${currentFields}&hourly=${hourlyFields}&models=ecmwf_ifs&wind_speed_unit=ms&forecast_days=${forecastDays}&timezone=auto`;

    try {
      let res = await fetchOpenMeteoWithGuard('forecast', url);
      // 만약 ecmwf_ifs 일시 오류 시 ecmwf_ifs025 모델로 1회 안전 폴백
      if (!res.ok) {
        const fallbackBaseUrl = getOpenMeteoEndpointUrl('forecast');
        const fallbackUrl = `${fallbackBaseUrl}?latitude=${qLat}&longitude=${qLng}&current=${currentFields}&hourly=${hourlyFields}&models=ecmwf_ifs025&wind_speed_unit=ms&forecast_days=${forecastDays}&timezone=auto`;
        res = await fetchOpenMeteoWithGuard('forecast', fallbackUrl);
      }

      if (!res.ok) throw new Error(`Weather fetch failed: ${res.statusText}`);
      const data = await res.json();
      const current = data.current;

      // Windy.com과 완전 일치하도록 포인트 해당 좌표의 ECMWF IFS 9km 풍향·풍속을 원형 그대로 사용
      // (수십 km 떨어진 내항 조위관측소 풍속계로 덮어쓰지 않음)
      const finalWindSpeed = Math.round((current.wind_speed_10m ?? 2.0) * 10) / 10;
      const finalWindDir = Math.round(current.wind_direction_10m ?? 0);

      // 물리적 검증(Physical Sanity Check): 돌풍(windGust)은 항상 일반 풍속 이상이어야 함 (풍속 > 돌풍 역전 차단)
      const rawGust = current.wind_gusts_10m != null ? Math.round(current.wind_gusts_10m * 10) / 10 : finalWindSpeed;
      const finalWindGust = Math.max(rawGust, finalWindSpeed);

      const hourlyTime: string[] = data.hourly?.time?.slice(0, maxHours) || [];
      const hourlyWindSpeed = (data.hourly?.wind_speed_10m?.slice(0, maxHours) || []).map((v: number) => Math.round(v * 10) / 10);
      const hourlyRawGust = data.hourly?.wind_gusts_10m?.slice(0, maxHours) || [];
      const hourlyWindGust = hourlyWindSpeed.map((spd: number, idx: number) => {
        const g = hourlyRawGust[idx] != null ? Math.round(hourlyRawGust[idx] * 10) / 10 : spd;
        return Math.max(g, spd);
      });
      const hourlyPressureMsl: number[] | undefined = Array.isArray(data.hourly?.pressure_msl)
        ? data.hourly.pressure_msl.slice(0, maxHours).map((v: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v * 10) / 10 : NaN))
        : undefined;
      const hourlyPrecipMm: number[] | undefined = Array.isArray(data.hourly?.precipitation)
        ? data.hourly.precipitation.slice(0, maxHours).map((v: number) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.round(v * 100) / 100 : 0))
        : undefined;
      const hourlyCloudCover: number[] | undefined = Array.isArray(data.hourly?.cloud_cover)
        ? data.hourly.cloud_cover.slice(0, maxHours).map((v: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : 0))
        : undefined;
      const hourlyShortwave: number[] | undefined = Array.isArray(data.hourly?.shortwave_radiation)
        ? data.hourly.shortwave_radiation.slice(0, maxHours).map((v: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v * 10) / 10 : 0))
        : undefined;

      const curHourPrefix = typeof current.time === 'string' ? current.time.slice(0, 13) : '';
      const matchedIdx = curHourPrefix ? hourlyTime.findIndex((t) => t.slice(0, 13) === curHourPrefix) : -1;
      const refIdx = matchedIdx >= 0 ? matchedIdx : hourlyTime.length - 1;
      const pressureDeltas = computePressureDeltas(hourlyPressureMsl, refIdx);
      const precip24hMm = hourlyPrecipMm ? computeCumulativePrecip(hourlyPrecipMm, refIdx, 24) : undefined;
      const precip72hMm = hourlyPrecipMm ? computeCumulativePrecip(hourlyPrecipMm, refIdx, 72) : undefined;

      const result: WeatherData = {
        temp: Math.round(current.temperature_2m * 10) / 10,
        apparentTemp: Math.round(current.apparent_temperature * 10) / 10,
        humidity: Math.round(current.relative_humidity_2m ?? 65),
        weatherCode: current.weather_code,
        weatherText: getWeatherText(current.weather_code),
        windSpeed: finalWindSpeed,
        windDirection: finalWindDir,
        windGust: finalWindGust,
        pressureHpa: typeof current.surface_pressure === 'number' ? Math.round(current.surface_pressure * 10) / 10 : 1013.25,
        pressureMslHpa: typeof current.pressure_msl === 'number' ? Math.round(current.pressure_msl * 10) / 10 : undefined,
        pressureDelta3h: pressureDeltas.delta3h,
        pressureDelta6h: pressureDeltas.delta6h,
        precip1hMm: typeof current.precipitation === 'number' ? Math.round(Math.max(0, current.precipitation) * 100) / 100 : undefined,
        precip24hMm,
        precip72hMm,
        cloudCoverPct: typeof current.cloud_cover === 'number' ? Math.round(current.cloud_cover) : undefined,
        shortwaveRadWm2: typeof current.shortwave_radiation === 'number' ? Math.round(current.shortwave_radiation * 10) / 10 : undefined,
        utcOffsetSeconds: typeof data.utc_offset_seconds === 'number' ? data.utc_offset_seconds : undefined,
        isObserved: false,
        hourly: {
          time: hourlyTime,
          temp: (data.hourly?.temperature_2m?.slice(0, maxHours) || []).map((v: number) => Math.round(v * 10) / 10),
          apparentTemp: Array.isArray(data.hourly?.apparent_temperature) ? data.hourly.apparent_temperature.slice(0, maxHours).map((v: number) => Math.round(v * 10) / 10) : undefined,
          windSpeed: hourlyWindSpeed,
          windDirection: data.hourly?.wind_direction_10m?.slice(0, maxHours) || [],
          windGust: hourlyWindGust,
          pop: data.hourly?.precipitation_probability?.slice(0, maxHours) || [],
          weatherCode: data.hourly?.weather_code?.slice(0, maxHours) || [],
          pressureHpa: Array.isArray(data.hourly?.surface_pressure) ? data.hourly.surface_pressure.slice(0, maxHours) : undefined,
          pressureMslHpa: hourlyPressureMsl,
          precipitationMm: hourlyPrecipMm,
          cloudCoverPct: hourlyCloudCover,
          shortwaveRadWm2: hourlyShortwave,
        },
      };

      // 캐시 저장
      const expireAt = Date.now() + WEATHER_CACHE_TTL_MS;
      memoryWeatherCache.set(cacheKey, { data: result, expireAt });
      if (typeof window !== 'undefined') {
        try {
          localStorage.setItem(cacheKey, JSON.stringify({ data: result, expireAt }));
        } catch {}
      }

      return result;
    } catch (err) {
      console.warn('Weather API fallback used:', err);
      const nearest = findNearestKhoaStation(lat, lng);
      const khoaWind = isOverseasCoordinate(lat, lng) ? null : await getCachedKhoaWind(nearest.station.code).catch(() => null);

      const fallback: WeatherData = {
        temp: 18.5,
        apparentTemp: 17.8,
        humidity: 68,
        weatherCode: 1,
        weatherText: getWeatherText(1),
        windSpeed: (khoaWind && typeof khoaWind.wspd === 'number') ? Math.round(khoaWind.wspd * 10) / 10 : 2.0,
        windDirection: (khoaWind && typeof khoaWind.wndrct === 'number') ? Math.round(khoaWind.wndrct) : 315, // 북서풍
        windGust: 3.5,
        isObserved: !!khoaWind,
        observedStationName: khoaWind ? nearest.station.name : undefined,
        observedDistanceKm: khoaWind ? nearest.distanceKm : undefined,
        hourly: {
          time: Array.from({ length: 24 }, (_, i) => `${i}:00`),
          temp: Array.from({ length: 24 }, () => 18),
          windSpeed: Array.from({ length: 24 }, () => 2.0),
          windDirection: Array.from({ length: 24 }, () => 315),
          windGust: Array.from({ length: 24 }, () => 3.5),
          pop: Array.from({ length: 24 }, () => 10),
        },
      };

      memoryWeatherCache.set(cacheKey, {
        data: fallback,
        expireAt: Date.now() + OPEN_METEO_FAILURE_CACHE_MS,
      });
      return fallback;
    } finally {
      inFlightWeatherRequests.delete(cacheKey);
    }
  })();

  inFlightWeatherRequests.set(cacheKey, reqPromise);
  return reqPromise;
}

/** Open-Meteo Marine API 호출 및 국립해양조사원 실측 수온 & ROMS 해류 융합 (단위 km/h -> m/s 정규화, 15분 캐시 적용) */
export async function fetchMarineData(
  lat: number,
  lng: number,
  options?: OpenMeteoFetchOptions
): Promise<MarineData> {
  const forecastDays = Math.max(1, Math.min(7, Math.round(options?.forecastDays ?? 4)));
  const maxHours = forecastDays * 24;
  const gridLat = Math.round(lat * 100) / 100;
  const gridLng = Math.round(lng * 100) / 100;
  const daysSuffix = forecastDays === 4 ? '' : `_d${forecastDays}`;
  const cacheKey = `exfish_marine_v4_${gridLat.toFixed(2)}_${gridLng.toFixed(2)}${daysSuffix}`;

  // 1. 메모리 캐시 검사
  const mem = memoryMarineCache.get(cacheKey);
  if (mem && mem.expireAt > Date.now()) {
    return mem.data;
  }

  // 2. LocalStorage 캐시 검사
  if (typeof window !== 'undefined') {
    try {
      const raw = localStorage.getItem(cacheKey);
      if (raw) {
        const item: CachedItem<MarineData> = JSON.parse(raw);
        if (item && item.expireAt > Date.now()) {
          memoryMarineCache.set(cacheKey, item);
          return item.data;
        }
      }
    } catch {}
  }

  // 3. In-flight 요청 중복 방지
  if (inFlightMarineRequests.has(cacheKey)) {
    return inFlightMarineRequests.get(cacheKey)!;
  }

  const reqPromise = (async () => {
    const baseUrl = getOpenMeteoEndpointUrl('marine');
    const qLat = snapOpenMeteoCoord(lat);
    const qLng = snapOpenMeteoCoord(lng);
    const url = `${baseUrl}?latitude=${qLat}&longitude=${qLng}&current=wave_height,wave_direction,wave_period,ocean_current_velocity,ocean_current_direction,sea_surface_temperature&hourly=wave_height,wave_period,sea_surface_temperature,ocean_current_velocity,ocean_current_direction&forecast_days=${forecastDays}&timezone=auto`;

    const nearest = findNearestKhoaStation(lat, lng);
    const khoaTempPromise = isOverseasCoordinate(lat, lng) ? Promise.resolve(null) : getCachedKhoaWaterTemp(nearest.station.code).catch(() => null);
    const romsPromise = isOverseasCoordinate(lat, lng) ? Promise.resolve(null) : getCachedKhoaRoms(lat, lng).catch(() => null);

    try {
      const [res, khoaTemp, roms] = await Promise.all([
        fetchOpenMeteoWithGuard('marine', url),
        khoaTempPromise,
        romsPromise,
      ]);

      if (!res.ok) throw new Error(`Marine fetch failed: ${res.statusText}`);
      const data = await res.json();
      const current = data.current;
      const hourly = data.hourly;

      // 실측 수온 우선 반영
      let finalSst = current.sea_surface_temperature != null ? Math.round(current.sea_surface_temperature * 10) / 10 : 17.2;
      let isObservedTemp = false;
      let observedTempStationName: string | undefined = undefined;

      if (khoaTemp && typeof khoaTemp.wtem === 'number' && !isNaN(khoaTemp.wtem)) {
        finalSst = Math.round(khoaTemp.wtem * 10) / 10;
        isObservedTemp = true;
        observedTempStationName = nearest.station.name;
      }

      // [단위 교정 버그 픽스] Open-Meteo ocean_current_velocity는 km/h 단위이므로 m/s로 정규화 (/ 3.6)
      // 이전 버전은 km/h를 m/s로 오인하여 12노트(울돌목 초과) 쓰나미급 조류가 산출되던 오류 완벽 해결
      const rawCurrentKmh = current.ocean_current_velocity;
      const openMeteoCurrentMps = rawCurrentKmh != null ? Math.round((rawCurrentKmh / 3.6) * 100) / 100 : 0.25;

      // ROMS 수치예측모델 유향/유속 우선 반영 (ROMS crsp는 이미 m/s 단위)
      let finalCurrentVel = openMeteoCurrentMps;
      let finalCurrentDir = current.ocean_current_direction ?? 135;
      let isRomsCurrent = false;

      if (roms && typeof roms.crsp === 'number' && !isNaN(roms.crsp) && typeof roms.crdir === 'number') {
        finalCurrentVel = Math.round(roms.crsp * 100) / 100;
        finalCurrentDir = Math.round(roms.crdir);
        isRomsCurrent = true;
      }

      // hourly currentVelocity도 km/h -> m/s로 일관되게 정규화
      const hourlyCurrentVel = (hourly?.ocean_current_velocity?.slice(0, maxHours) || []).map(
        (kmh: number | null) => (kmh != null ? Math.round((kmh / 3.6) * 100) / 100 : 0.25)
      );

      const result: MarineData = {
        seaSurfaceTemp: finalSst,
        waveHeight: current.wave_height != null ? Math.round(current.wave_height * 10) / 10 : 0.6,
        waveDirection: current.wave_direction ?? 180,
        wavePeriod: current.wave_period != null ? Math.round(current.wave_period) : 5,
        currentVelocity: finalCurrentVel,
        currentDirection: finalCurrentDir,
        utcOffsetSeconds: typeof data.utc_offset_seconds === 'number' ? data.utc_offset_seconds : undefined,
        isObservedTemp,
        observedTempStationName,
        isRomsCurrent,
        hourly: {
          time: hourly?.time?.slice(0, maxHours) || [],
          seaSurfaceTemp: hourly?.sea_surface_temperature?.slice(0, maxHours) || [],
          waveHeight: hourly?.wave_height?.slice(0, maxHours) || [],
          wavePeriod: hourly?.wave_period?.slice(0, maxHours) || [],
          currentVelocity: hourlyCurrentVel,
          currentDirection: hourly?.ocean_current_direction?.slice(0, maxHours) || [],
        },
      };

      // 캐시 저장
      const expireAt = Date.now() + WEATHER_CACHE_TTL_MS;
      memoryMarineCache.set(cacheKey, { data: result, expireAt });
      if (typeof window !== 'undefined') {
        try {
          localStorage.setItem(cacheKey, JSON.stringify({ data: result, expireAt }));
        } catch {}
      }

      return result;
    } catch (err) {
      console.warn('Marine API fallback used:', err);
      const khoaTemp = await khoaTempPromise.catch(() => null);

      const fallbackMarine: MarineData = {
        seaSurfaceTemp: khoaTemp && typeof khoaTemp.wtem === 'number' ? Math.round(khoaTemp.wtem * 10) / 10 : 17.4,
        waveHeight: 0.5,
        waveDirection: 210,
        wavePeriod: 6,
        currentVelocity: 0.25,
        currentDirection: 140,
        isObservedTemp: !!khoaTemp,
        observedTempStationName: khoaTemp ? nearest.station.name : undefined,
        hourly: {
          time: Array.from({ length: 24 }, (_, i) => `${i}:00`),
          seaSurfaceTemp: Array.from({ length: 24 }, () => 17.4),
          waveHeight: Array.from({ length: 24 }, () => 0.5),
          currentVelocity: Array.from({ length: 24 }, () => 0.25),
          currentDirection: Array.from({ length: 24 }, () => 140),
        },
      };
      memoryMarineCache.set(cacheKey, {
        data: fallbackMarine,
        expireAt: Date.now() + OPEN_METEO_FAILURE_CACHE_MS,
      });
      return fallbackMarine;
    } finally {
      inFlightMarineRequests.delete(cacheKey);
    }
  })();

  inFlightMarineRequests.set(cacheKey, reqPromise);
  return reqPromise;
}

export interface BatchCoordItem {
  gridKey: string;
  lat: number;
  lng: number;
}

/**
 * 다수 포인트 리스트용 초경량 Open-Meteo 배치 조회 (최대 40좌표/호출)
 * - 한국(KR) 리스트에서 KHOA 관측소/ROMS 개별 직렬 호출로 인한 30~90초 지연 및 30개 상한 잘림 해결
 * - /api-openmeteo/forecast + /api-openmeteo/marine 다중 좌표 배치를 병렬 1회 호출로 수신
 */
export async function fetchBatchEnvironmentSummaries(
  coords: BatchCoordItem[]
): Promise<Map<string, { weather: WeatherData; marine: MarineData }>> {
  const resultMap = new Map<string, { weather: WeatherData; marine: MarineData }>();
  if (coords.length === 0) return resultMap;

  const missing: BatchCoordItem[] = [];
  const nowMs = Date.now();

  for (const item of coords) {
    const gridLat = Math.round(item.lat * 100) / 100;
    const gridLng = Math.round(item.lng * 100) / 100;
    const wKey4 = `exfish_weather_v4_${gridLat.toFixed(2)}_${gridLng.toFixed(2)}`;
    const wKey1 = `${wKey4}_d1`;
    const mKey4 = `exfish_marine_v4_${gridLat.toFixed(2)}_${gridLng.toFixed(2)}`;
    const mKey1 = `${mKey4}_d1`;

    const wHit = memoryWeatherCache.get(wKey1) ?? memoryWeatherCache.get(wKey4);
    const mHit = memoryMarineCache.get(mKey1) ?? memoryMarineCache.get(mKey4);

    if (wHit && wHit.expireAt > nowMs && mHit && mHit.expireAt > nowMs) {
      resultMap.set(item.gridKey, {
        weather: { ...wHit.data, weatherText: getWeatherText(wHit.data.weatherCode) },
        marine: mHit.data,
      });
    } else {
      missing.push(item);
    }
  }

  if (missing.length === 0) return resultMap;

  const CHUNK_SIZE = 40;
  for (let offset = 0; offset < missing.length; offset += CHUNK_SIZE) {
    const chunk = missing.slice(offset, offset + CHUNK_SIZE);
    const lats = chunk.map((c) => snapOpenMeteoCoord(c.lat)).join(',');
    const lngs = chunk.map((c) => snapOpenMeteoCoord(c.lng)).join(',');

    const forecastBase = getOpenMeteoEndpointUrl('forecast');
    const marineBase = getOpenMeteoEndpointUrl('marine');
    const forecastUrl = `${forecastBase}?latitude=${lats}&longitude=${lngs}&current=temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m,wind_direction_10m,wind_gusts_10m,surface_pressure&models=ecmwf_ifs&wind_speed_unit=ms&forecast_days=1&timezone=auto`;
    const marineUrl = `${marineBase}?latitude=${lats}&longitude=${lngs}&current=wave_height,wave_direction,wave_period,ocean_current_velocity,ocean_current_direction,sea_surface_temperature&forecast_days=1&timezone=auto`;

    try {
      const [wResInit, mRes] = await Promise.all([
        fetchOpenMeteoWithGuard('forecast', forecastUrl).catch(() => null),
        fetchOpenMeteoWithGuard('marine', marineUrl).catch(() => null),
      ]);

      let wRes = wResInit;
      if (!wRes || !wRes.ok) {
        const fbBase = getOpenMeteoEndpointUrl('forecast');
        const fbUrl = `${fbBase}?latitude=${lats}&longitude=${lngs}&current=temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m,wind_direction_10m,wind_gusts_10m,surface_pressure&models=ecmwf_ifs025&wind_speed_unit=ms&forecast_days=1&timezone=auto`;
        wRes = await fetchOpenMeteoWithGuard('forecast', fbUrl).catch(() => null);
      }

      const wJsonRaw = wRes && wRes.ok ? await wRes.json().catch(() => null) : null;
      const mJsonRaw = mRes && mRes.ok ? await mRes.json().catch(() => null) : null;

      const wList: any[] = Array.isArray(wJsonRaw) ? wJsonRaw : wJsonRaw ? [wJsonRaw] : [];
      const mList: any[] = Array.isArray(mJsonRaw) ? mJsonRaw : mJsonRaw ? [mJsonRaw] : [];

      for (let i = 0; i < chunk.length; i++) {
        const item = chunk[i];
        const wEntry = wList[i]?.current;
        const mEntry = mList[i]?.current;
        if (!wEntry && !mEntry) continue;

        const windSpeed = Math.round(((wEntry?.wind_speed_10m ?? 2.0) as number) * 10) / 10;
        const rawGust = wEntry?.wind_gusts_10m != null ? Math.round(wEntry.wind_gusts_10m * 10) / 10 : windSpeed;
        const weatherCode = typeof wEntry?.weather_code === 'number' ? wEntry.weather_code : 1;

        const weather: WeatherData = {
          temp: Math.round(((wEntry?.temperature_2m ?? 18.0) as number) * 10) / 10,
          apparentTemp: Math.round(((wEntry?.apparent_temperature ?? wEntry?.temperature_2m ?? 18.0) as number) * 10) / 10,
          humidity: Math.round((wEntry?.relative_humidity_2m ?? 65) as number),
          weatherCode,
          weatherText: getWeatherText(weatherCode),
          windSpeed,
          windDirection: Math.round((wEntry?.wind_direction_10m ?? 0) as number),
          windGust: Math.max(rawGust, windSpeed),
          pressureHpa: typeof wEntry?.surface_pressure === 'number' ? Math.round(wEntry.surface_pressure * 10) / 10 : 1013.25,
          utcOffsetSeconds: typeof wList[i]?.utc_offset_seconds === 'number' ? wList[i].utc_offset_seconds : undefined,
          isObserved: false,
          hourly: {
            time: [],
            temp: [],
            windSpeed: [],
            windDirection: [],
            windGust: [],
            pop: [],
          },
        };

        const rawCurKmh = mEntry?.ocean_current_velocity;
        const curMps = rawCurKmh != null ? Math.round((rawCurKmh / 3.6) * 100) / 100 : 0.25;
        const marine: MarineData = {
          seaSurfaceTemp: mEntry?.sea_surface_temperature != null ? Math.round(mEntry.sea_surface_temperature * 10) / 10 : 17.2,
          waveHeight: mEntry?.wave_height != null ? Math.round(mEntry.wave_height * 10) / 10 : 0.5,
          waveDirection: mEntry?.wave_direction ?? 180,
          wavePeriod: mEntry?.wave_period != null ? Math.round(mEntry.wave_period) : 5,
          currentVelocity: curMps,
          currentDirection: mEntry?.ocean_current_direction ?? 135,
          utcOffsetSeconds: typeof mList[i]?.utc_offset_seconds === 'number' ? mList[i].utc_offset_seconds : undefined,
          isObservedTemp: false,
          isRomsCurrent: false,
          hourly: {
            time: [],
            seaSurfaceTemp: [],
            waveHeight: [],
            wavePeriod: [],
            currentVelocity: [],
            currentDirection: [],
          },
        };

        resultMap.set(item.gridKey, { weather, marine });
      }
    } catch (err) {
      console.warn('[WeatherAPI] Batch environment summary fetch failed:', err);
    }
  }

  return resultMap;
}

/** 포인트 위경도로부터 공식 Windy.com 상세 웹페이지 URL 생성 (현재 언어 경로 반영) */
export function getWindyWebUrl(lat: number, lng: number, locale?: UiLocale): string {
  const loc = activeLocale(locale);
  const langPrefix = loc === 'ja' ? 'ja/' : loc === 'ko' ? 'ko/' : '';
  const latFormatted = lat.toFixed(3);
  const lngFormatted = lng.toFixed(3);
  return `https://www.windy.com/${langPrefix}${latFormatted}/${lngFormatted}?${latFormatted},${lngFormatted},13,i:pressure,p:cities,m:eHmajGb`;
}

/** 단위 변환 헬퍼 (SI 경계 위임) */
export function formatWindSpeed(valMs: number, unit?: 'ms' | 'knot' | 'kmh' | 'mph'): string {
  return formatWindSi(valMs, unit);
}

export function formatCurrentVelocity(valMs: number, unit?: 'knot' | 'ms' | 'cms'): string {
  return formatCurrentSi(valMs, unit);
}

export interface SwellRisk {
  level: 'SAFE' | 'CAUTION' | 'DANGER';
  title: string;
  badgeColor: string;
  energyScore: number;
  description: string;
}

/** 유의파고(m) 및 파주기(s) 결합 너울성(Swell) 위험도 판정 */
export function calculateSwellRisk(waveHeight: number, wavePeriod: number, locale?: UiLocale): SwellRisk {
  const loc = activeLocale(locale);
  const energy = (waveHeight ** 2) * wavePeriod;
  if (energy >= 12 || waveHeight >= 1.6 || (wavePeriod >= 9 && waveHeight >= 0.9)) {
    return {
      level: 'DANGER',
      title: loc === 'ja' ? 'うねり・高波警報' : loc === 'en' ? 'High Swell Warning' : '너울성 파도 경보',
      badgeColor: 'bg-rose-500/20 text-rose-300 border-rose-500/50',
      energyScore: Math.round(energy * 10) / 10,
      description:
        loc === 'ja'
          ? '長周期のうねりが堤防・磯を洗う恐れがあります。危険な先端部への立入は避けてください。'
          : loc === 'en'
          ? 'Long-period swell may wash over exposed rocks and breakwaters. Stay clear of low ledges.'
          : '긴 파주기의 너울이 갯바위를 덮칠 수 있습니다. 간출여 진입을 절대 금지하세요.',
    };
  }
  if (energy >= 5.5 || waveHeight >= 1.0 || wavePeriod >= 7.5) {
    return {
      level: 'CAUTION',
      title: loc === 'ja' ? 'うねり注意' : loc === 'en' ? 'Swell Caution' : '너울 주의보',
      badgeColor: 'bg-amber-500/20 text-amber-300 border-amber-500/50',
      energyScore: Math.round(energy * 10) / 10,
      description:
        loc === 'ja'
          ? '断続的なセットうねりに注意してください。ライフジャケットを着用し足元を確認してください。'
          : loc === 'en'
          ? 'Intermittent swell sets possible. Wear a PFD and watch footing near the waterline.'
          : '간헐적인 세트 너울이 발생할 수 있습니다. 구명조끼를 필히 착용하고 발판 침수에 유의하세요.',
    };
  }
  return {
    level: 'SAFE',
    title: loc === 'ja' ? '波・うねり良好' : loc === 'en' ? 'Calm Seas' : '해상 파도 양호',
    badgeColor: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/50',
    energyScore: Math.round(energy * 10) / 10,
    description:
      loc === 'ja'
        ? 'うねりエネルギーが低く、岸壁・防波堤からの釣行に良好な海況です。'
        : loc === 'en'
        ? 'Low swell energy. Favorable sea state for shore and breakwater fishing.'
        : '너울 에너지가 낮아 도보 포인트 및 갯바위 진입에 양호한 상태입니다.',
  };
}

export interface HistoricalHourEnv {
  temp?: number;
  windSpeed?: number;
  windDirection?: number;
  waterTemp?: number;
  waveHeight?: number;
  wavePeriod?: number;
  currentVelocity?: number;
  currentDirection?: number;
}

/**
 * 최근 90일 이내 특정 날짜(YYYY-MM-DD)의 시간별 기상·해양 과거 데이터 조회
 * (/api-openmeteo/forecast, /api-openmeteo/marine -> Edge CDN 24h 캐시)
 */
export async function fetchHistoricalWeatherAndMarine(
  lat: number,
  lng: number,
  dateStr: string,
  targetHour: number
): Promise<HistoricalHourEnv> {
  const hourIdx = Math.max(0, Math.min(23, Math.floor(targetHour)));
  const qLat = snapOpenMeteoCoord(lat);
  const qLng = snapOpenMeteoCoord(lng);

  const weatherUrl = `${getOpenMeteoEndpointUrl('forecast')}?latitude=${qLat}&longitude=${qLng}&hourly=temperature_2m,wind_speed_10m,wind_direction_10m&wind_speed_unit=ms&start_date=${dateStr}&end_date=${dateStr}&timezone=auto`;
  const marineUrl = `${getOpenMeteoEndpointUrl('marine')}?latitude=${qLat}&longitude=${qLng}&hourly=wave_height,wave_period,sea_surface_temperature,ocean_current_velocity,ocean_current_direction&start_date=${dateStr}&end_date=${dateStr}&timezone=auto`;

  const [wRes, mRes] = await Promise.allSettled([
    fetchOpenMeteoWithGuard('forecast', weatherUrl),
    fetchOpenMeteoWithGuard('marine', marineUrl),
  ]);

  const out: HistoricalHourEnv = {};

  if (wRes.status === 'fulfilled' && wRes.value.ok) {
    try {
      const wJson = await wRes.value.json();
      const h = wJson?.hourly;
      if (h?.temperature_2m?.[hourIdx] != null) out.temp = Math.round(Number(h.temperature_2m[hourIdx]) * 10) / 10;
      if (h?.wind_speed_10m?.[hourIdx] != null) out.windSpeed = Math.round(Number(h.wind_speed_10m[hourIdx]) * 10) / 10;
      if (h?.wind_direction_10m?.[hourIdx] != null) out.windDirection = Math.round(Number(h.wind_direction_10m[hourIdx]));
    } catch {}
  }

  if (mRes.status === 'fulfilled' && mRes.value.ok) {
    try {
      const mJson = await mRes.value.json();
      const h = mJson?.hourly;
      if (h?.sea_surface_temperature?.[hourIdx] != null) out.waterTemp = Math.round(Number(h.sea_surface_temperature[hourIdx]) * 10) / 10;
      if (h?.wave_height?.[hourIdx] != null) out.waveHeight = Math.round(Number(h.wave_height[hourIdx]) * 10) / 10;
      if (h?.wave_period?.[hourIdx] != null) out.wavePeriod = Math.round(Number(h.wave_period[hourIdx]) * 10) / 10;
      if (h?.ocean_current_velocity?.[hourIdx] != null) {
        out.currentVelocity = Math.round((Number(h.ocean_current_velocity[hourIdx]) / 3.6) * 100) / 100;
      }
      if (h?.ocean_current_direction?.[hourIdx] != null) {
        out.currentDirection = Math.round(Number(h.ocean_current_direction[hourIdx]));
      }
    } catch {}
  }

  return out;
}

/**
 * Open-Meteo Flood API (GloFAS v4) 하천 유량 조회 (6시간 캐시, 실패 시 null 격리 폴백)
 */
export async function fetchRiverDischargeData(
  lat: number,
  lng: number,
  options?: { pastDays?: number; forecastDays?: number; baselineFallbackM3s?: number }
): Promise<RiverDischargeData | null> {
  const qLat = snapOpenMeteoCoord(lat);
  const qLng = snapOpenMeteoCoord(lng);
  const pastDays = Math.max(0, Math.min(30, Math.round(options?.pastDays ?? 2)));
  const forecastDays = Math.max(1, Math.min(30, Math.round(options?.forecastDays ?? 7)));
  const cacheKey = `exfish_flood_v1_${qLat}_${qLng}_${pastDays}_${forecastDays}`;

  const mem = memoryFloodCache.get(cacheKey);
  if (mem && mem.expireAt > Date.now()) {
    return mem.data;
  }

  const existing = inFlightFloodRequests.get(cacheKey);
  if (existing) return existing;

  const reqPromise = (async (): Promise<RiverDischargeData | null> => {
    const baseUrl = getOpenMeteoEndpointUrl('flood');
    const url = `${baseUrl}?latitude=${qLat}&longitude=${qLng}&daily=river_discharge,river_discharge_median&past_days=${pastDays}&forecast_days=${forecastDays}`;
    try {
      const res = await fetchOpenMeteoWithGuard('flood', url);
      if (!res.ok) return null;
      const json = await res.json();
      const time: string[] = Array.isArray(json?.daily?.time) ? json.daily.time : [];
      const discharges: number[] = Array.isArray(json?.daily?.river_discharge)
        ? json.daily.river_discharge.map((v: any) => (typeof v === 'number' && Number.isFinite(v) ? v : 0))
        : [];
      const medians: number[] = Array.isArray(json?.daily?.river_discharge_median)
        ? json.daily.river_discharge_median.map((v: any) => (typeof v === 'number' && Number.isFinite(v) ? v : 0))
        : [];
      if (time.length === 0 || discharges.length === 0) return null;

      const latestIdx = Math.min(time.length - 1, discharges.length - 1);
      const dischargeM3s = discharges[latestIdx];
      const rawMedian = medians[latestIdx];
      const baselineMedianM3s =
        typeof rawMedian === 'number' && rawMedian > 0
          ? rawMedian
          : options?.baselineFallbackM3s ?? 1;
      const result: RiverDischargeData = {
        lat: Number(qLat),
        lng: Number(qLng),
        date: time[latestIdx],
        dischargeM3s: Math.round(dischargeM3s * 100) / 100,
        baselineMedianM3s: Math.round(baselineMedianM3s * 100) / 100,
        anomalyRatio: computeDischargeAnomalyRatio(dischargeM3s, baselineMedianM3s),
        daily: {
          time,
          riverDischarge: discharges,
          riverDischargeMedian: medians,
        },
      };
      memoryFloodCache.set(cacheKey, { data: result, expireAt: Date.now() + FLOOD_CACHE_TTL_MS });
      return result;
    } catch {
      return null;
    }
  })();

  inFlightFloodRequests.set(cacheKey, reqPromise);
  try {
    return await reqPromise;
  } finally {
    inFlightFloodRequests.delete(cacheKey);
  }
}
