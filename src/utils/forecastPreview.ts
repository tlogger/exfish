import type { MarineData, TideDayInfo, WeatherData } from '../types';
import type { UiLocale } from '../core/config/countryManifest';
import { calculateTideDay } from './tideEngine';
import { getWeatherText } from './weatherApi';

function formatLocalIsoHourPrefix(dt: Date): string {
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  const h = String(dt.getHours()).padStart(2, '0');
  return `${y}-${m}-${d}T${h}`;
}

function findHourlyIndex(
  times: string[] | undefined,
  targetDate: Date,
  fallbackIdx: number
): number {
  if (!times || times.length === 0) return -1;
  const prefix = formatLocalIsoHourPrefix(targetDate);
  const exact = times.findIndex((t) => typeof t === 'string' && t.startsWith(prefix));
  if (exact >= 0) return exact;
  return Math.min(times.length - 1, Math.max(0, fallbackIdx));
}

export interface ForecastPreviewResult {
  weather: WeatherData | null;
  marine: MarineData | null;
  tide: TideDayInfo | null;
}

/**
 * 바람 오버레이 시간 슬라이더(+0h ~ +24h) 시각에 맞춰
 * 선택 포인트의 풍향/풍속, 조류, 수온, 조위(수심)를 동기화한 프리뷰 스냅샷을 생성합니다.
 */
export function resolveForecastAtOffset(
  weather: WeatherData | null,
  marine: MarineData | null,
  tide: TideDayInfo | null,
  spot: { lat: number; lng: number } | null,
  hourOffset: number,
  uiLocale?: UiLocale,
  now: Date = new Date()
): ForecastPreviewResult {
  if (hourOffset <= 0) {
    return { weather, marine, tide };
  }

  const targetDate = new Date(now.getTime() + hourOffset * 3600 * 1000);
  const targetHour = targetDate.getHours();
  const fallbackIdx = now.getHours() + hourOffset;

  let previewWeather = weather;
  if (weather && weather.hourly) {
    const wIdx = findHourlyIndex(weather.hourly.time, targetDate, fallbackIdx);
    if (wIdx >= 0) {
      const nextWindSpeed =
        typeof weather.hourly.windSpeed?.[wIdx] === 'number'
          ? weather.hourly.windSpeed[wIdx]
          : weather.windSpeed;
      const nextWindDir =
        typeof weather.hourly.windDirection?.[wIdx] === 'number'
          ? weather.hourly.windDirection[wIdx]
          : weather.windDirection;
      const nextWindGust =
        typeof weather.hourly.windGust?.[wIdx] === 'number'
          ? Math.max(weather.hourly.windGust[wIdx], nextWindSpeed)
          : Math.max(weather.windGust, nextWindSpeed);
      const nextTemp =
        typeof weather.hourly.temp?.[wIdx] === 'number'
          ? weather.hourly.temp[wIdx]
          : weather.temp;
      const nextCode =
        typeof weather.hourly.weatherCode?.[wIdx] === 'number'
          ? weather.hourly.weatherCode[wIdx]
          : weather.weatherCode;
      const nextPressure =
        typeof weather.hourly.pressureHpa?.[wIdx] === 'number'
          ? weather.hourly.pressureHpa[wIdx]
          : weather.pressureHpa;

      previewWeather = {
        ...weather,
        temp: nextTemp,
        weatherCode: nextCode,
        weatherText: getWeatherText(nextCode, uiLocale),
        windSpeed: nextWindSpeed,
        windDirection: nextWindDir,
        windGust: nextWindGust,
        pressureHpa: nextPressure,
      };
    }
  }

  let previewMarine = marine;
  if (marine && marine.hourly) {
    const mIdx = findHourlyIndex(marine.hourly.time, targetDate, fallbackIdx);
    if (mIdx >= 0) {
      const nextCurVel =
        typeof marine.hourly.currentVelocity?.[mIdx] === 'number'
          ? marine.hourly.currentVelocity[mIdx]
          : marine.currentVelocity;
      const nextCurDir =
        typeof marine.hourly.currentDirection?.[mIdx] === 'number'
          ? marine.hourly.currentDirection[mIdx]
          : marine.currentDirection;
      const nextWave =
        typeof marine.hourly.waveHeight?.[mIdx] === 'number'
          ? marine.hourly.waveHeight[mIdx]
          : marine.waveHeight;
      const nextPeriod =
        typeof marine.hourly.wavePeriod?.[mIdx] === 'number'
          ? marine.hourly.wavePeriod[mIdx]
          : marine.wavePeriod;
      const nextSst =
        typeof marine.hourly.seaSurfaceTemp?.[mIdx] === 'number'
          ? marine.hourly.seaSurfaceTemp[mIdx]
          : marine.seaSurfaceTemp;

      previewMarine = {
        ...marine,
        currentVelocity: nextCurVel,
        currentDirection: nextCurDir,
        waveHeight: nextWave,
        wavePeriod: nextPeriod,
        seaSurfaceTemp: nextSst,
      };
    }
  }

  let previewTide = tide;
  const sameDay =
    targetDate.getFullYear() === now.getFullYear() &&
    targetDate.getMonth() === now.getMonth() &&
    targetDate.getDate() === now.getDate();

  if (sameDay && tide?.hourlyCurve?.length) {
    previewTide = {
      ...tide,
      hourlyCurve: tide.hourlyCurve.map((pt) => ({
        ...pt,
        isCurrent: pt.hour === targetHour,
      })),
    };
  } else if (!sameDay && spot) {
    const nextDayTide = calculateTideDay(spot.lat, spot.lng, targetDate);
    previewTide = {
      ...nextDayTide,
      hourlyCurve: nextDayTide.hourlyCurve.map((pt) => ({
        ...pt,
        isCurrent: pt.hour === targetHour,
      })),
    };
  }

  return {
    weather: previewWeather,
    marine: previewMarine,
    tide: previewTide,
  };
}
