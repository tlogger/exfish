/**
 * ExFish 낚시 환경 및 종합 여건 점수 엔진
 * [유지보수 규칙] 가중치·감점·캡 로직 변경 시 src/components/BiteScoreHelpModal.tsx(낚시지수 기준)도 함께 업데이트해야 합니다.
 */
import type {
  BiteScoreBreakdown,
  CurrentUnit,
  FishingSpot,
  MarineData,
  SpeciesBiteScore,
  TideDayInfo,
  WeatherData,
  WindUnit,
} from '../types';
import { calculateBiteScore } from './biteScore';
import { getCachedAppConfig } from '../core/config/appConfigStore';
import { formatDepthSi, formatTempSi } from '../core/units/siBoundary';
import type { UiLocale } from '../core/config/countryManifest';
import {
  classifyRelativeWind,
  resolveCastCenterDeg,
} from './spotComparison';

export type RelativeWindClass = ReturnType<typeof classifyRelativeWind>['windClass'];
import {
  calculateSwellRisk,
  formatCurrentVelocity,
  formatWindSpeed,
  getWeatherText,
} from './weatherApi';

export interface EnvironmentScoreBreakdown {
  totalScore: number;
  windScore: number;
  waveScore: number;
  currentScore: number;
  weatherScore: number;
  rainPenalty: number;
  tempComfortPenalty: number;
  apparentTempC?: number;
  weatherCode?: number;
  windClass: RelativeWindClass;
  windLabel: string;
  dominantPenalty: 'WIND' | 'WAVE' | 'CURRENT' | 'WEATHER' | 'NONE';
  isHazardOverride: boolean;
  windSpeedMs: number;
  windGustMs: number;
  waveHeightM: number;
  wavePeriodS: number;
  currentVelocityMs: number;
}

export interface FishingConditionBreakdown {
  conditionScore: number;
  environment: EnvironmentScoreBreakdown;
  biteScore: number;
  isCapped: boolean;
  grade: '출조 추천' | '무난' | '주의' | '출조 비추천';
  bullets: [string, string, string];
  topSpeciesSubFactors?: SpeciesBiteScore['subFactors'];
  topSpeciesName?: string;
  topSpeciesScore?: number;
}

export interface HourlyConditionPoint {
  offsetHours: number;
  hourLabel: string;
  dateTimeLabel: string;
  condition: FishingConditionBreakdown;
  inlineSummary: string;
  isLowEnv: boolean;
  tempC: number;
  apparentTempC: number;
  waterTempC: number;
  weatherText: string;
}

export interface GoldenWindow48h {
  offsetHours: number;
  timeLabel: string;
  tideState: string;
  topSpeciesName: string;
  score: number;
  reason: string;
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function getEnvWindLabel(windClass: RelativeWindClass, locale?: UiLocale): string {
  const loc = locale ?? getCachedAppConfig().uiLocale ?? 'ko';
  if (loc === 'ja') {
    switch (windClass) {
      case 'TAILWIND': return '追い風';
      case 'CROSSWIND': return '横風';
      case 'HEADWIND': return '向かい風';
      case 'NO_ARC': default: return '方向未設定';
    }
  }
  if (loc === 'en') {
    switch (windClass) {
      case 'TAILWIND': return 'Tailwind';
      case 'CROSSWIND': return 'Crosswind';
      case 'HEADWIND': return 'Headwind';
      case 'NO_ARC': default: return 'Unset';
    }
  }
  switch (windClass) {
    case 'TAILWIND':
      return '등바람';
    case 'CROSSWIND':
      return '옆바람';
    case 'HEADWIND':
      return '맞바람';
    case 'NO_ARC':
    default:
      return '방향 미설정';
  }
}

export function localizeConditionGrade(
  grade: FishingConditionBreakdown['grade'],
  locale?: UiLocale
): string {
  const loc = locale ?? getCachedAppConfig().uiLocale ?? 'ko';
  if (loc === 'ko') return grade;
  if (loc === 'ja') {
    if (grade === '출조 추천') return '釣行おすすめ';
    if (grade === '무난') return '良好';
    if (grade === '주의') return '注意';
    return '釣行非推奨';
  }
  if (grade === '출조 추천') return 'Go';
  if (grade === '무난') return 'Fair';
  if (grade === '주의') return 'Caution';
  return 'No-Go';
}

/**
 * 강수(WMO 날씨 코드 및 강수확률) 감점 산출 (0~45점)
 */
function calculateRainPenalty(weatherCode?: number, pop?: number): { penalty: number; isThunderstorm: boolean } {
  let codePenalty = 0;
  let isThunderstorm = false;

  if (typeof weatherCode === 'number') {
    if (weatherCode >= 95) {
      codePenalty = 45; // 뇌우
      isThunderstorm = true;
    } else if (weatherCode === 65 || weatherCode === 82) {
      codePenalty = 35; // 강한 비 / 강한 소나기
    } else if (weatherCode === 63 || weatherCode === 73 || weatherCode === 75 || weatherCode === 81) {
      codePenalty = 25; // 보통 비 / 눈 / 소나기
    } else if (weatherCode === 61 || weatherCode === 71 || weatherCode === 80) {
      codePenalty = 18; // 약한 비 / 눈 / 소나기
    } else if (weatherCode === 51 || weatherCode === 53 || weatherCode === 55) {
      codePenalty = 10; // 이슬비
    }
  }

  let popPenalty = 0;
  if (typeof pop === 'number') {
    if (pop >= 80) popPenalty = 15;
    else if (pop >= 60) popPenalty = 8;
  }

  return {
    penalty: Math.max(codePenalty, popPenalty),
    isThunderstorm,
  };
}

/**
 * 체감기온 기반 낚시 쾌적도 감점 산출 (0~45점)
 * - 쾌적 구간(10~26°C): 0점
 * - 저온(<10°C): 5~10°C(-2/°C), 0~5°C(-3/°C), <0°C(-2.5/°C, 최대 45점)
 * - 고온(>26°C): 26~30°C(-2.5/°C), 30~34°C(-4/°C), >34°C(-4/°C, 최대 45점)
 */
function calculateApparentTempPenalty(apparentTemp?: number): number {
  if (typeof apparentTemp !== 'number' || Number.isNaN(apparentTemp)) return 0;

  if (apparentTemp < 10) {
    if (apparentTemp >= 5) return Math.round((10 - apparentTemp) * 2);
    if (apparentTemp >= 0) return Math.round(10 + (5 - apparentTemp) * 3);
    return Math.round(25 + Math.min(20, (0 - apparentTemp) * 2.5));
  }
  if (apparentTemp > 26) {
    if (apparentTemp <= 30) return Math.round((apparentTemp - 26) * 2.5);
    if (apparentTemp <= 34) return Math.round(10 + (apparentTemp - 30) * 4);
    return Math.round(26 + Math.min(19, (apparentTemp - 34) * 4));
  }
  return 0;
}

/**
 * 낚시꾼 관점의 물리적 출조/캐스팅 환경 점수(0~100) 산출
 * 가중치: 바람·캐스팅 45% / 파고·너울 35% / 조류 안정 20%
 *       + 기상 쾌적도(강수·체감기온) 감점 + 단일 위험 하한 오버라이드
 */
export function calculateEnvironmentScore(
  spot: Pick<FishingSpot, 'casting_start_deg' | 'casting_end_deg' | 'casting_directions'>,
  weather: Pick<WeatherData, 'windSpeed' | 'windDirection' | 'windGust'> &
    Partial<Pick<WeatherData, 'weatherCode' | 'apparentTemp' | 'temp'>> & { pop?: number },
  marine: Pick<MarineData, 'waveHeight' | 'wavePeriod' | 'currentVelocity'>
): EnvironmentScoreBreakdown {
  const castCenter = resolveCastCenterDeg(spot);
  const { windClass } = classifyRelativeWind(castCenter, weather.windDirection);
  const windLabel = getEnvWindLabel(windClass);
  const speed = Math.max(0, weather.windSpeed ?? 0);
  const gust = Math.max(0, weather.windGust ?? speed);

  // 1. 바람·캐스팅 (45%) — 맞바람/옆바람 4m/s 초과 시 캐스팅 난이도 급증, 6m/s 초과 시 사실상 캐스팅 불가
  let rawWind: number;
  if (windClass === 'TAILWIND') {
    rawWind = speed <= 5 ? 100 : clamp(100 - (speed - 5) * 10, 20, 100);
  } else if (windClass === 'HEADWIND') {
    if (speed <= 4) rawWind = 100 - speed * 12.5; // 4m/s -> 50점
    else if (speed <= 6) rawWind = 50 - (speed - 4) * 20; // 5m/s -> 30점, 6m/s -> 10점
    else rawWind = clamp(10 - (speed - 6) * 5, 0, 10); // 8m/s+ -> 0점
  } else {
    // CROSSWIND 또는 NO_ARC
    if (speed <= 4) rawWind = 100 - speed * 10; // 4m/s -> 60점
    else if (speed <= 6) rawWind = 60 - (speed - 4) * 20; // 5m/s -> 40점, 6m/s -> 20점
    else rawWind = clamp(20 - (speed - 6) * 10, 0, 20); // 8m/s+ -> 0점
  }
  const gustPenalty = gust >= 11 ? clamp((gust - 11) * 6, 0, 30) : 0;
  const windScore = clamp(Math.round(rawWind - gustPenalty), 0, 100);

  // 2. 파고·너울 (35%)
  const waveHeight = Math.max(0, marine.waveHeight ?? 0);
  const wavePeriod = marine.wavePeriod && marine.wavePeriod > 0 ? marine.wavePeriod : 5.0;
  const swell = calculateSwellRisk(waveHeight, wavePeriod);
  const rawWave = clamp(Math.round(100 - swell.energyScore * 6.5 - waveHeight * 18), 0, 100);
  const waveScore = swell.level === 'DANGER' ? Math.min(rawWave, 25) : rawWave;

  // 3. 조류 안정 (20%)
  const vel = Math.max(0, marine.currentVelocity ?? 0);
  const currentScore =
    vel <= 0.35
      ? 100
      : clamp(Math.round(100 - ((vel - 0.35) / 0.65) * 85), 0, 100);

  // 4. 기상 쾌적도(강수 + 체감기온) 감점
  const { penalty: rainPenalty, isThunderstorm } = calculateRainPenalty(weather.weatherCode, weather.pop);
  const resolvedApparentTemp =
    typeof weather.apparentTemp === 'number'
      ? weather.apparentTemp
      : typeof weather.temp === 'number'
        ? weather.temp
        : undefined;
  const tempComfortPenalty = calculateApparentTempPenalty(resolvedApparentTemp);
  const weatherScore = clamp(100 - rainPenalty - tempComfortPenalty, 0, 100);
  const weatherDirectPenalty = Math.round((100 - weatherScore) * 0.45);

  // 5. 가중합 + 기상 감점 + 비보상형 위험 하한 오버라이드
  const weighted = Math.round(windScore * 0.45 + waveScore * 0.35 + currentScore * 0.2);
  const minAxis = Math.min(windScore, waveScore, currentScore);
  const isHazard =
    isThunderstorm ||
    swell.level === 'DANGER' ||
    waveHeight >= 1.5 ||
    speed >= 10 ||
    gust >= 14 ||
    (windClass === 'HEADWIND' && speed >= 6.0) ||
    (windClass === 'CROSSWIND' && speed >= 6.5);
  const totalScore = clamp(
    Math.min(weighted - weatherDirectPenalty, minAxis + 25, isHazard ? 35 : 100),
    0,
    100
  );

  let dominantPenalty: EnvironmentScoreBreakdown['dominantPenalty'] = 'NONE';
  const minWithWeather = Math.min(minAxis, weatherScore);
  if (minWithWeather < 75) {
    if (weatherScore === minWithWeather && weatherScore < minAxis) dominantPenalty = 'WEATHER';
    else if (windScore === minAxis) dominantPenalty = 'WIND';
    else if (waveScore === minAxis) dominantPenalty = 'WAVE';
    else dominantPenalty = 'CURRENT';
  }

  return {
    totalScore,
    windScore,
    waveScore,
    currentScore,
    weatherScore,
    rainPenalty,
    tempComfortPenalty,
    apparentTempC: resolvedApparentTemp,
    weatherCode: weather.weatherCode,
    windClass,
    windLabel,
    dominantPenalty,
    isHazardOverride: isHazard,
    windSpeedMs: speed,
    windGustMs: gust,
    waveHeightM: waveHeight,
    wavePeriodS: wavePeriod,
    currentVelocityMs: vel,
  };
}

/**
 * 환경 점수(낚시꾼 관점)와 입질 점수(물고기 관점)를 50:50 결합하고
 * env < 50 구간에서 부드러운 smoothstep 상한 캡을 적용한 종합 낚시 여건 점수 산출
 */
export function calculateFishingCondition(
  env: EnvironmentScoreBreakdown,
  bite: BiteScoreBreakdown,
  windUnit: WindUnit = 'ms',
  currentUnit: CurrentUnit = 'ms',
  topSpeciesName?: string
): FishingConditionBreakdown {
  const rawBlend = Math.round(0.5 * env.totalScore + 0.5 * bite.totalScore);

  let cap = 100;
  if (env.totalScore <= 35) {
    cap = env.totalScore + 10;
  } else if (env.totalScore < 50) {
    const t = (env.totalScore - 35) / 15;
    const smoothT = t * t * (3 - 2 * t);
    cap = Math.round(45 + 30 * smoothT);
  }

  const conditionScore = Math.min(rawBlend, cap);
  const isCapped = rawBlend > conditionScore;

  let grade: FishingConditionBreakdown['grade'];
  if (conditionScore >= 75) grade = '출조 추천';
  else if (conditionScore >= 55) grade = '무난';
  else if (conditionScore >= 35) grade = '주의';
  else grade = '출조 비추천';

  const loc = getCachedAppConfig().uiLocale ?? 'ko';
  const resolvedTopName = topSpeciesName ?? bite.topSpecies?.speciesName;
  const gustSuffix =
    env.windGustMs >= 11
      ? loc === 'ja' ? ' · 突風注意' : loc === 'en' ? ' · Gusts' : ' · 돌풍 주의'
      : '';
  const weatherNotes: string[] = [];
  if (env.rainPenalty >= 18) weatherNotes.push(loc === 'ja' ? '雨による減点' : loc === 'en' ? 'Rain penalty' : '강수 감점');
  else if (env.rainPenalty > 0) weatherNotes.push(loc === 'ja' ? '霧雨・小雨' : loc === 'en' ? 'Light rain' : '이슬비/강수');
  if (env.tempComfortPenalty >= 10 && typeof env.apparentTempC === 'number') {
    const appStr = formatTempSi(env.apparentTempC);
    weatherNotes.push(
      loc === 'ja'
        ? `体感 ${appStr}`
        : loc === 'en'
        ? `Feels ${appStr}`
        : `체감 ${appStr}`
    );
  }
  const weatherSuffix = weatherNotes.length > 0 ? ` · ${weatherNotes.join(', ')}` : '';
  const lockSuffix = bite.topSpeciesSubFactors?.isStrictlyInactive
    ? loc === 'ja'
      ? ' · 非活性時間帯'
      : loc === 'en'
      ? ' · Off-peak hours'
      : ' · 야간/주간 비활성 주의'
    : '';

  const waveStr = formatDepthSi(env.waveHeightM);
  const bullets: [string, string, string] =
    loc === 'ja'
      ? [
          `風: ${env.windLabel} ${formatWindSpeed(env.windSpeedMs, windUnit)}${gustSuffix}${weatherSuffix}`,
          `波・潮流: ${waveStr} (${env.wavePeriodS.toFixed(0)}s) · 流速 ${formatCurrentVelocity(env.currentVelocityMs, currentUnit)}`,
          `活性: ${resolvedTopName ?? '対象魚'} ${bite.totalScore}点${lockSuffix}`,
        ]
      : loc === 'en'
      ? [
          `Wind: ${env.windLabel} ${formatWindSpeed(env.windSpeedMs, windUnit)}${gustSuffix}${weatherSuffix}`,
          `Wave & Flow: ${waveStr} (${env.wavePeriodS.toFixed(0)}s) · ${formatCurrentVelocity(env.currentVelocityMs, currentUnit)}`,
          `Bite: ${resolvedTopName ?? 'Target'} ${bite.totalScore}pt${lockSuffix}`,
        ]
      : [
          `바람: ${env.windLabel} ${formatWindSpeed(env.windSpeedMs, windUnit)}${gustSuffix}${weatherSuffix}`,
          `파고·조류: ${waveStr} (${env.wavePeriodS.toFixed(0)}s) · 유속 ${formatCurrentVelocity(env.currentVelocityMs, currentUnit)}`,
          `입질: ${resolvedTopName ?? '대상어'} 중심 ${bite.totalScore}점${lockSuffix}`,
        ];

  return {
    conditionScore,
    environment: env,
    biteScore: bite.totalScore,
    isCapped,
    grade,
    bullets,
    topSpeciesSubFactors: bite.topSpeciesSubFactors,
    topSpeciesName: resolvedTopName,
    topSpeciesScore: bite.topSpecies?.score,
  };
}

function findHourlyIndex(
  times: string[] | undefined,
  prefix: string,
  targetHour: number
): number {
  if (!times || times.length === 0) return -1;
  const exactIdx = times.findIndex((t) => t.startsWith(prefix));
  if (exactIdx >= 0) return exactIdx;
  // weatherApi.ts 비패딩 폴백 포맷 ("0:00", "9:00") 대응
  return targetHour % times.length;
}

function sliceHourlyInputs(
  weather: WeatherData,
  marine: MarineData,
  tide: TideDayInfo,
  nowHour: number,
  tDate: Date,
  offset: number
): { simWeather: WeatherData; simMarine: MarineData; simTide: TideDayInfo; curvePt: TideDayInfo['hourlyCurve'][number] | undefined; dayShift: number; tHour: number } {
  const tHour = tDate.getHours();
  const y = tDate.getFullYear();
  const m = String(tDate.getMonth() + 1).padStart(2, '0');
  const d = String(tDate.getDate()).padStart(2, '0');
  const hh = String(tHour).padStart(2, '0');
  const prefix = `${y}-${m}-${d}T${hh}:00`;

  const wIdx = offset === 0 ? -1 : findHourlyIndex(weather.hourly?.time, prefix, tHour);
  const mIdx = offset === 0 ? -1 : findHourlyIndex(marine.hourly?.time, prefix, tHour);

  const simPop =
    wIdx >= 0 && weather.hourly?.pop?.[wIdx] != null
      ? weather.hourly.pop[wIdx]
      : undefined;

  const simWeatherCode =
    offset === 0 || wIdx < 0
      ? weather.weatherCode
      : weather.hourly?.weatherCode?.[wIdx] ?? weather.weatherCode;

  const simTemp =
    offset === 0 || wIdx < 0
      ? weather.temp
      : weather.hourly.temp[wIdx] ?? weather.temp;

  const simApparentTemp =
    offset === 0 || wIdx < 0
      ? weather.apparentTemp
      : weather.hourly.apparentTemp?.[wIdx] ??
        Math.round((simTemp + (weather.apparentTemp - weather.temp)) * 10) / 10;

  const simWeather: WeatherData & { pop?: number } =
    offset === 0 || wIdx < 0
      ? { ...weather, pop: simPop }
      : {
          ...weather,
          temp: simTemp,
          apparentTemp: simApparentTemp,
          weatherCode: simWeatherCode,
          weatherText:
            typeof weather.hourly?.weatherCode?.[wIdx] === 'number'
              ? getWeatherText(weather.hourly.weatherCode[wIdx])
              : weather.weatherText,
          windSpeed: weather.hourly.windSpeed[wIdx] ?? weather.windSpeed,
          windDirection: weather.hourly.windDirection[wIdx] ?? weather.windDirection,
          windGust: weather.hourly.windGust?.[wIdx] ?? weather.windGust,
          pop: simPop,
        };

  const simMarine: MarineData =
    offset === 0 || mIdx < 0 || !marine.hourly
      ? marine
      : {
          ...marine,
          seaSurfaceTemp: marine.hourly.seaSurfaceTemp[mIdx] ?? marine.seaSurfaceTemp,
          waveHeight: marine.hourly.waveHeight[mIdx] ?? marine.waveHeight,
          wavePeriod: marine.hourly.wavePeriod?.[mIdx] ?? marine.wavePeriod ?? 5.0,
          currentVelocity: marine.hourly.currentVelocity[mIdx] ?? marine.currentVelocity,
          currentDirection: marine.hourly.currentDirection[mIdx] ?? marine.currentDirection,
        };

  const dayShift = Math.floor((nowHour + offset) / 24);
  const curvePt =
    (tide.hourly72Curve && tide.hourly72Curve.length > 0
      ? tide.hourly72Curve.find((c) => c.hour === dayShift * 24 + tHour)
      : undefined) || tide.hourlyCurve?.find((c) => c.hour === tHour);

  const simMul = (((tide.mulNumber - 1 + dayShift) % 15) + 15) % 15 + 1;
  const simTide: TideDayInfo = {
    ...tide,
    mulNumber: simMul,
    hourlyCurve: curvePt ? [{ ...curvePt, hour: tHour }] : tide.hourlyCurve,
  };

  return { simWeather, simMarine, simTide, curvePt, dayShift, tHour };
}

/**
 * 현재 시각 기준 향후 N시간(기본 24시간, +0h ~ +23h) 1시간 단위 낚시 여건 예보 생성
 */
export function build12HourConditionForecast(
  spot: FishingSpot,
  weather: WeatherData | null,
  marine: MarineData | null,
  tide: TideDayInfo | null,
  favoriteSpecies?: string[],
  baseTime: Date = new Date(),
  actualDepthM?: number,
  windUnit: WindUnit = 'ms',
  currentUnit: CurrentUnit = 'ms',
  hours = 24
): HourlyConditionPoint[] {
  if (!weather || !marine || !tide) return [];

  const nowHour = baseTime.getHours();
  const points: HourlyConditionPoint[] = [];

  for (let offset = 0; offset < hours; offset++) {
    const tDate = new Date(baseTime.getTime() + offset * 3600 * 1000);
    const { simWeather, simMarine, simTide, tHour } = sliceHourlyInputs(
      weather,
      marine,
      tide,
      nowHour,
      tDate,
      offset
    );

    const env = calculateEnvironmentScore(spot, simWeather, simMarine);
    const bite = calculateBiteScore(
      spot,
      simWeather,
      simMarine,
      simTide,
      favoriteSpecies,
      tDate,
      actualDepthM
    );
    const condition = calculateFishingCondition(
      env,
      bite,
      windUnit,
      currentUnit,
      bite.topSpecies?.speciesName
    );

    const loc = getCachedAppConfig().uiLocale ?? 'ko';
    const mLabel = tDate.getMonth() + 1;
    const dLabel = tDate.getDate();
    const hhLabel = String(tHour).padStart(2, '0');
    const dayNames =
      loc === 'ja'
        ? ['日', '月', '火', '水', '木', '金', '土']
        : loc === 'en'
        ? ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
        : ['일', '월', '화', '수', '목', '금', '토'];
    const dow = dayNames[tDate.getDay()];
    const hourLabel =
      loc === 'ja'
        ? `${mLabel}/${dLabel} ${hhLabel}時`
        : loc === 'en'
        ? `${mLabel}/${dLabel} ${hhLabel}:00`
        : `${mLabel}/${dLabel} ${hhLabel}시`;
    const dateTimeLabel = `${tDate.getFullYear()}.${String(mLabel).padStart(2, '0')}.${String(dLabel).padStart(2, '0')} (${dow}) ${hhLabel}:00`;
    const inlineSummary =
      loc === 'ja'
        ? `${hourLabel} · 指数 ${condition.conditionScore} (環境 ${env.totalScore} / 活性 ${bite.totalScore}) · ${env.windLabel} ${formatWindSpeed(env.windSpeedMs, windUnit)}`
        : loc === 'en'
        ? `${hourLabel} · Cond ${condition.conditionScore} (Env ${env.totalScore} / Bite ${bite.totalScore}) · ${env.windLabel} ${formatWindSpeed(env.windSpeedMs, windUnit)}`
        : `${hourLabel} · 여건 ${condition.conditionScore} (환경 ${env.totalScore} / 입질 ${bite.totalScore}) · ${env.windLabel} ${formatWindSpeed(env.windSpeedMs, windUnit)}`;

    points.push({
      offsetHours: offset,
      hourLabel,
      dateTimeLabel,
      condition,
      inlineSummary,
      isLowEnv: env.totalScore < 40 || condition.isCapped,
      tempC: simWeather.temp,
      apparentTempC: simWeather.apparentTemp,
      waterTempC: simMarine.seaSurfaceTemp,
      weatherText: simWeather.weatherText,
    });
  }

  return points;
}

/**
 * 향후 48시간 내 환경 여건과 입질 지수를 결합한 Top 3 황금 출조 시간대 자동 탐색
 */
export function findTopGoldenWindows48h(
  spot: FishingSpot,
  weather: WeatherData | null,
  marine: MarineData | null,
  tide: TideDayInfo | null,
  favoriteSpecies?: string[],
  baseTime: Date = new Date()
): GoldenWindow48h[] {
  if (!weather || !marine || !tide) return [];

  const nowHour = baseTime.getHours();
  const candidates: GoldenWindow48h[] = [];

  for (let offset = 0; offset <= 47; offset++) {
    const tDate = new Date(baseTime.getTime() + offset * 3600 * 1000);
    const { simWeather, simMarine, simTide, curvePt, dayShift, tHour } = sliceHourlyInputs(
      weather,
      marine,
      tide,
      nowHour,
      tDate,
      offset
    );

    const env = calculateEnvironmentScore(spot, simWeather, simMarine);
    const bite = calculateBiteScore(spot, simWeather, simMarine, simTide, favoriteSpecies, tDate);
    const condition = calculateFishingCondition(env, bite, 'ms', 'ms', bite.topSpecies?.speciesName);

    let adjustedScore = condition.conditionScore;
    if (curvePt?.isFeedingTime) adjustedScore = Math.min(100, adjustedScore + 4);

    const hh = String(tHour).padStart(2, '0');
    const dayLabel = dayShift === 0 ? '오늘' : dayShift === 1 ? '내일' : '모레';
    const tideState = curvePt?.stateText || '조류 변화';
    const reason = curvePt?.isFeedingTime
      ? `${tideState} · ${curvePt.feedingLabel || '피딩골든'}`
      : `${tideState} · ${env.windLabel}`;

    candidates.push({
      offsetHours: offset,
      timeLabel: `${dayLabel} ${hh}:00`,
      tideState,
      topSpeciesName: bite.topSpecies?.speciesName || '대상어',
      score: adjustedScore,
      reason,
    });
  }

  const sorted = [...candidates].sort((a, b) => b.score - a.score);
  const picked: GoldenWindow48h[] = [];
  for (const item of sorted) {
    if (picked.every((p) => Math.abs(p.offsetHours - item.offsetHours) >= 3)) {
      picked.push(item);
      if (picked.length >= 3) break;
    }
  }

  return picked;
}
