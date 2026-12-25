import * as SunCalc from 'suncalc';
import { Capacitor } from '@capacitor/core';
import { getCachedAppConfig } from '../../../core/config/appConfigStore';
import {
  calculateTideDay,
  findNearestHarbor,
  formatJapanTideNameLocalized,
  getDistanceKm,
  getKoreanLunarDay,
  getMoonAge,
  JAPAN_HARBORS,
} from '../../../utils/tideEngine';
import { buildSwtcFromJmaWindow, type JmaTideWindowResponse } from '../../../utils/jmaTideParser';
import {
  getKhoaTideForecast,
  type KhoaTideForecastResult,
  type KhoaTideStation,
} from '../../../utils/tideService';
import { fetchMarineData, fetchWeatherData } from '../../../utils/weatherApi';
import type { CountryEnvProvider, UnifiedEnvironmentResult } from '../types';

function padZero(num: number): string {
  return num < 10 ? `0${num}` : `${num}`;
}

function getJmaProxyEndpointUrl(): string {
  if (typeof window !== 'undefined' && Capacitor.isNativePlatform()) {
    return 'https://exfish.vercel.app/api-jma-tide';
  }
  if (typeof window !== 'undefined' && window.location?.protocol?.startsWith('http')) {
    return '/api-jma-tide';
  }
  return 'https://exfish.vercel.app/api-jma-tide';
}

/**
 * 일본 기상청(JMA) 공식 추산 조위표 프록시 조회 (24시간 CDN 캐시 + 6시간 localStorage 캐시)
 */
async function fetchJmaOfficialTide(
  lat: number,
  lng: number,
  baseDate: Date
): Promise<KhoaTideForecastResult | null> {
  const nearest = findNearestHarbor(lat, lng);
  const harbor = nearest.code ? nearest : JAPAN_HARBORS.find((h) => h.name === nearest.name) ?? JAPAN_HARBORS[0];
  if (!harbor?.code) return null;

  const activeLoc = getCachedAppConfig().uiLocale ?? 'ja';
  const dateKey = `${baseDate.getFullYear()}-${padZero(baseDate.getMonth() + 1)}-${padZero(baseDate.getDate())}`;
  const cacheKey = `exfish_jma_tide_v1_${activeLoc}_${harbor.code}_${dateKey}`;

  if (typeof window !== 'undefined') {
    try {
      const raw = localStorage.getItem(cacheKey);
      if (raw) {
        const cached = JSON.parse(raw);
        if (cached && cached.expireAt > Date.now() && cached.data?.tideDayInfo) {
          return cached.data;
        }
      }
    } catch {}
  }

  try {
    const url = `${getJmaProxyEndpointUrl()}?code=${encodeURIComponent(harbor.code)}&date=${encodeURIComponent(dateKey)}`;
    const res = await fetch(url, { signal: AbortSignal.timeout(6500) });
    if (!res.ok) return null;
    const payload = (await res.json()) as JmaTideWindowResponse;
    const swtcWeekly = buildSwtcFromJmaWindow(payload);
    if (!swtcWeekly) return null;

    const todayParsed = payload.days.find((d) => d.dateStr === dateKey);
    const noonDate = new Date(baseDate.getFullYear(), baseDate.getMonth(), baseDate.getDate(), 12, 0, 0);
    const moonAge = getMoonAge(noonDate);
    const lunarDay = getKoreanLunarDay(noonDate);
    const mulText = formatJapanTideNameLocalized(lunarDay, activeLoc);
    const lunarDateStr =
      activeLoc === 'ja'
        ? `月齢 ${Math.round(moonAge * 10) / 10}`
        : activeLoc === 'en'
        ? `Lunar Day ${lunarDay}`
        : `음력 ${lunarDay}일`;

    const sunTimes = SunCalc.getTimes(noonDate, lat, lng);
    const sunrise =
      sunTimes.sunrise && !isNaN(sunTimes.sunrise.getTime())
        ? `${padZero(sunTimes.sunrise.getHours())}:${padZero(sunTimes.sunrise.getMinutes())}`
        : '06:30';
    const sunset =
      sunTimes.sunset && !isNaN(sunTimes.sunset.getTime())
        ? `${padZero(sunTimes.sunset.getHours())}:${padZero(sunTimes.sunset.getMinutes())}`
        : '18:30';

    const unifiedTide = calculateTideDay(lat, lng, baseDate, { swtcWeekly });
    const events = swtcWeekly.days[0]?.events.map((e) => ({
      type: e.type,
      typeLabel: e.typeLabel,
      time: e.time,
      height: e.height,
      diff: e.diff,
    })) ?? [];

    const hourlyCurve = todayParsed
      ? todayParsed.hourly.map((height, hour) => ({
          hour,
          time: `${padZero(hour)}:00`,
          height,
        }))
      : unifiedTide.hourlyCurve.slice(0, 24).map((p) => ({
          hour: p.hour,
          time: p.timeStr,
          height: p.height,
        }));

    const currentHeight = hourlyCurve[baseDate.getHours()]?.height ?? unifiedTide.hourlyCurve[0]?.height ?? 100;
    const nowH = baseDate.getHours() + baseDate.getMinutes() / 60;
    const nextEv = events.find((e) => {
      const [eh, em] = e.time.split(':').map(Number);
      return eh * 60 + em >= nowH * 60;
    });
    const currentStateText = nextEv
      ? nextEv.type === 'HIGH'
        ? activeLoc === 'ja'
          ? `${nextEv.time} 満潮に向けて上げ潮`
          : activeLoc === 'en'
          ? `Rising toward ${nextEv.time} High Tide`
          : `${nextEv.time} 만조 향해 들물 진행 중`
        : activeLoc === 'ja'
          ? `${nextEv.time} 干潮に向けて下げ潮`
          : activeLoc === 'en'
          ? `Falling toward ${nextEv.time} Low Tide`
          : `${nextEv.time} 간조 향해 날물 진행 중`
      : activeLoc === 'ja'
        ? '潮止まり'
        : activeLoc === 'en'
        ? 'Slack Tide'
        : '조석 안정기';

    const distanceKm = Math.round(getDistanceKm(lat, lng, harbor.lat, harbor.lng) * 10) / 10;
    const station: KhoaTideStation = {
      code: `JMA_${harbor.code}`,
      name:
        activeLoc === 'ja'
          ? `${harbor.name} (気象庁)`
          : activeLoc === 'en'
          ? `${harbor.name} (JMA Official)`
          : `${harbor.name} (일본 기상청)`,
      region: harbor.region,
      lat: harbor.lat,
      lng: harbor.lng,
      meanRange: harbor.meanRange,
      highLagHours: harbor.highLagHours,
      datumZ0: (harbor.meanZ0 ?? 100) / 100,
    };

    const result: KhoaTideForecastResult = {
      station,
      distanceKm,
      targetDateStr: dateKey,
      mulText: unifiedTide.mulText || mulText,
      lunarDateStr: unifiedTide.lunarDateStr || lunarDateStr,
      sunrise,
      sunset,
      events,
      hourlyCurve,
      currentHeight,
      currentStateText,
      source: 'JMA_OFFICIAL',
      tideDayInfo: unifiedTide,
      swtcWeekly,
    };

    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem(
          cacheKey,
          JSON.stringify({ expireAt: Date.now() + 6 * 60 * 60 * 1000, data: result })
        );
      } catch {}
    }

    return result;
  } catch (err) {
    console.warn('[jpProvider] JMA official tide fetch failed, falling back to Open-Meteo:', err);
    return null;
  }
}

/**
 * 일본(JP) 표준 프로바이더
 * - 조석: 일본 기상청(JMA) 공식 추산 조위표 프록시(1순위, 0분/0cm) -> Open-Meteo sea_level_height_msl(2순위) -> JAPAN_HARBORS 오프라인 조화엔진(3순위)
 * - 환경: Open-Meteo ECMWF IFS 9km(Windy.com 일치 기본 유지) + Open-Meteo Marine
 */
export const jpEnvProvider: CountryEnvProvider = {
  countryCode: 'JP',

  async getTideForecast(lat, lng, baseDate = new Date()) {
    const jmaResult = await fetchJmaOfficialTide(lat, lng, baseDate);
    if (jmaResult) return jmaResult;
    // JMA 프록시 장애 시 Open-Meteo Marine -> JAPAN_HARBORS 오프라인 폴백
    return getKhoaTideForecast(lat, lng, baseDate);
  },

  async getEnvironmentData(lat, lng, options): Promise<UnifiedEnvironmentResult> {
    const [weather, marine] = await Promise.all([
      fetchWeatherData(lat, lng, { forecastDays: options?.forecastDays }),
      fetchMarineData(lat, lng, { forecastDays: options?.forecastDays }),
    ]);

    return {
      weather,
      marine,
      providerCountry: 'JP',
      sources: {
        weather: 'OPENMETEO_ECMWF_IFS',
        marine: 'OPENMETEO_MARINE',
      },
    };
  },
};
