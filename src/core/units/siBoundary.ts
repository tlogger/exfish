import type { CurrentUnit, WindUnit } from '../../types';
import { getCachedAppConfig } from '../config/appConfigStore';
import {
  COUNTRY_MANIFESTS,
  type AppConfigV2,
  type DepthUnit,
  type DirectionConvention,
  type TempUnit,
  type UiLocale,
  type UnitPreset,
  type WeightUnit,
} from '../config/countryManifest';

/**
 * ExFish SI Boundary Layer
 *
 * 아키텍처 불변 원칙 (Strict SI Core):
 * 1. 모든 물리·입질·조석·환경 계산 엔진은 오직 국제표준(SI) 단위 및 단일 표준 방위각만 사용한다:
 *    - 풍속: m/s
 *    - 유속: m/s
 *    - 무게: g (물리 엔진 내부 kg = g / 1000)
 *    - 길이/수심/파고/비거리: m
 *    - 온도(기온/수온): °C
 *    - 풍향(windFromDeg): 0~360° 기상학 표준 FROM (0°=북에서 불어옴 → 남쪽으로 이동)
 *    - 조류 방향(currentToDeg): 0~360° 해양학 표준 TO (0°=북쪽으로 흘러감)
 * 2. 국가별/사용자별 단위계와 방향 관행은 이 경계 모듈에서만 입력 시 SI로 정규화하고,
 *    계산 완료 후 출력 시 해당 국가의 단위계·방향 관행으로 변환한다.
 */

export const GRAMS_PER_OUNCE = 28.349523125;
export const GRAMS_PER_GOU = 3.75;
export const METERS_PER_FOOT = 0.3048;
export const KNOTS_PER_MS = 1.9438444924;
export const KMH_PER_MS = 3.6;
export const MPH_PER_MS = 2.2369362921;

export function normalizeAngleDeg(deg: number): number {
  const n = Number(deg);
  if (!Number.isFinite(n)) return 0;
  return ((n % 360) + 360) % 360;
}

/** 현재 활성 국가 매니페스트 + 사용자 오버라이드가 병합된 완전한 단위/방향 프리셋 반환 */
export function getActiveUnitPreset(config?: AppConfigV2): UnitPreset {
  const cfg = config ?? getCachedAppConfig();
  const base = COUNTRY_MANIFESTS[cfg.homeRegion]?.unitPreset ?? COUNTRY_MANIFESTS.KR.unitPreset;
  return {
    windUnit: cfg.unitOverrides?.windUnit ?? base.windUnit,
    currentUnit: cfg.unitOverrides?.currentUnit ?? base.currentUnit,
    weightUnit: cfg.unitOverrides?.weightUnit ?? base.weightUnit,
    depthUnit: cfg.unitOverrides?.depthUnit ?? base.depthUnit,
    tempUnit: cfg.unitOverrides?.tempUnit ?? base.tempUnit,
    windDirectionConvention:
      cfg.unitOverrides?.windDirectionConvention ?? base.windDirectionConvention,
    currentDirectionConvention:
      cfg.unitOverrides?.currentDirectionConvention ?? base.currentDirectionConvention,
  };
}

// ============================================================================
// 1. Input -> SI 정규화 (계산 엔진 진입 전 경계)
// ============================================================================

export function windSpeedToSi(value: number, unit: WindUnit): number {
  switch (unit) {
    case 'knot':
      return value / KNOTS_PER_MS;
    case 'kmh':
      return value / KMH_PER_MS;
    case 'mph':
      return value / MPH_PER_MS;
    case 'ms':
    default:
      return value;
  }
}

export function currentVelocityToSi(value: number, unit: CurrentUnit): number {
  switch (unit) {
    case 'knot':
      return value / KNOTS_PER_MS;
    case 'cms':
      return value / 100;
    case 'ms':
    default:
      return value;
  }
}

export function weightToSi(value: number, unit: WeightUnit): number {
  switch (unit) {
    case 'oz':
      return value * GRAMS_PER_OUNCE;
    case 'gou':
      return value * GRAMS_PER_GOU;
    case 'g':
    default:
      return value;
  }
}

export function lengthToSi(value: number, unit: DepthUnit): number {
  return unit === 'ft' ? value * METERS_PER_FOOT : value;
}

export function tempToSi(value: number, unit: TempUnit): number {
  return unit === 'F' ? ((value - 32) * 5) / 9 : value;
}

/**
 * 사용자/국가 관행 풍향 각도 -> 내부 SI 풍향(FROM, 0°=북에서 불어옴)
 * - convention === 'from': 그대로 정규화 (예: 0° 북풍 -> 0°)
 * - convention === 'to'  : 180° 반전 (예: 180° 남쪽으로 가는 바람 -> 0° 북에서 오는 바람)
 */
export function windDirectionToSi(displayDeg: number, convention: DirectionConvention): number {
  const norm = normalizeAngleDeg(displayDeg);
  return convention === 'to' ? (norm + 180) % 360 : norm;
}

/**
 * 사용자/국가 관행 조류 방향 각도 -> 내부 SI 조류 방향(TO, 0°=북쪽으로 흘러감)
 * - convention === 'to'  : 그대로 정규화
 * - convention === 'from': 180° 반전
 */
export function currentDirectionToSi(displayDeg: number, convention: DirectionConvention): number {
  const norm = normalizeAngleDeg(displayDeg);
  return convention === 'from' ? (norm + 180) % 360 : norm;
}

// ============================================================================
// 2. SI -> Display 변환 (계산 완료 후 출력 경계)
// ============================================================================

export function windSpeedFromSi(valMs: number, unit: WindUnit): number {
  switch (unit) {
    case 'knot':
      return valMs * KNOTS_PER_MS;
    case 'kmh':
      return valMs * KMH_PER_MS;
    case 'mph':
      return valMs * MPH_PER_MS;
    case 'ms':
    default:
      return valMs;
  }
}

export function currentVelocityFromSi(valMs: number, unit: CurrentUnit): number {
  switch (unit) {
    case 'knot':
      return valMs * KNOTS_PER_MS;
    case 'cms':
      return valMs * 100;
    case 'ms':
    default:
      return valMs;
  }
}

export function weightFromSi(grams: number, unit: WeightUnit): number {
  switch (unit) {
    case 'oz':
      return grams / GRAMS_PER_OUNCE;
    case 'gou':
      return grams / GRAMS_PER_GOU;
    case 'g':
    default:
      return grams;
  }
}

export function lengthFromSi(meters: number, unit: DepthUnit): number {
  return unit === 'ft' ? meters / METERS_PER_FOOT : meters;
}

export function tempFromSi(celsius: number, unit: TempUnit): number {
  return unit === 'F' ? (celsius * 9) / 5 + 32 : celsius;
}

/** 내부 SI 풍향(FROM) -> 국가/사용자 관행 표기 각도 */
export function windDirectionFromSi(siFromDeg: number, convention: DirectionConvention): number {
  const norm = normalizeAngleDeg(siFromDeg);
  return convention === 'to' ? (norm + 180) % 360 : norm;
}

/** 내부 SI 조류 방향(TO) -> 국가/사용자 관행 표기 각도 */
export function currentDirectionFromSi(siToDeg: number, convention: DirectionConvention): number {
  const norm = normalizeAngleDeg(siToDeg);
  return convention === 'from' ? (norm + 180) % 360 : norm;
}

// ============================================================================
// 3. SI -> 로컬라이즈드 포맷 문자열
// ============================================================================

export function formatWindSi(valMs: number, unit?: WindUnit): string {
  const u = unit ?? getActiveUnitPreset().windUnit;
  const v = windSpeedFromSi(valMs, u);
  switch (u) {
    case 'knot':
      return `${v.toFixed(1)} kt`;
    case 'kmh':
      return `${v.toFixed(1)} km/h`;
    case 'mph':
      return `${v.toFixed(1)} mph`;
    case 'ms':
    default:
      return `${v.toFixed(1)} m/s`;
  }
}

export function formatCurrentSi(valMs: number, unit?: CurrentUnit): string {
  const u = unit ?? getActiveUnitPreset().currentUnit;
  const v = currentVelocityFromSi(valMs, u);
  switch (u) {
    case 'knot':
      return `${v.toFixed(1)} kt`;
    case 'cms':
      return `${v.toFixed(0)} cm/s`;
    case 'ms':
    default:
      return `${v.toFixed(2)} m/s`;
  }
}

export function formatWeightSi(grams: number, unit?: WeightUnit, locale?: UiLocale): string {
  const u = unit ?? getActiveUnitPreset().weightUnit;
  const loc = locale ?? getCachedAppConfig().uiLocale;
  const v = weightFromSi(grams, u);
  if (u === 'oz') {
    return `${v >= 1 ? v.toFixed(2) : v.toFixed(2)} oz`;
  }
  if (u === 'gou') {
    const suffix = loc === 'ja' ? '号' : loc === 'en' ? 'gou' : '호';
    const rounded = Math.round(v * 10) / 10;
    return `${rounded}${suffix}`;
  }
  return grams >= 10 ? `${Math.round(grams)}g` : `${Number(grams.toFixed(1))}g`;
}

export function formatDepthSi(meters: number, unit?: DepthUnit, decimals: number = 1): string {
  const u = unit ?? getActiveUnitPreset().depthUnit;
  const v = lengthFromSi(meters, u);
  return u === 'ft' ? `${v.toFixed(decimals)} ft` : `${v.toFixed(decimals)} m`;
}

export function formatDistanceSi(meters: number, unit?: DepthUnit): string {
  const u = unit ?? getActiveUnitPreset().depthUnit;
  if (u === 'ft') {
    const ft = lengthFromSi(meters, 'ft');
    return `${Math.round(ft)}ft`;
  }
  return `${Math.round(meters)}m`;
}

export function formatTempSi(celsius: number, unit?: TempUnit, withUnitSymbol: boolean = true): string {
  const u = unit ?? getActiveUnitPreset().tempUnit;
  const v = tempFromSi(celsius, u);
  if (!withUnitSymbol) return `${v.toFixed(1)}°`;
  return u === 'F' ? `${v.toFixed(1)}°F` : `${v.toFixed(1)}°C`;
}

export function formatCompass16(deg: number, locale?: UiLocale): string {
  const loc = locale ?? getCachedAppConfig().uiLocale ?? 'ko';
  const table: Record<UiLocale, string[]> = {
    ko: ['북', '북북동', '북동', '동북동', '동', '동남동', '남동', '남남동', '남', '남남서', '남서', '서남서', '서', '서북서', '북서', '북북서'],
    ja: ['北', '北北東', '北東', '東北東', '東', '東南東', '南東', '南南東', '南', '南南西', '南西', '西南西', '西', '西北西', '北西', '北北西'],
    en: ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'],
  };
  const norm = normalizeAngleDeg(deg);
  return table[loc][Math.round(norm / 22.5) % 16];
}

/**
 * 내부 SI 풍향(FROM)을 현재 국가/사용자 방향 관행('from' | 'to')과 언어에 맞춰 표기
 * 예: siFromDeg = 0° (북에서 남으로 부는 바람)
 *  - KR ('from', ko): "북풍"
 *  - JP ('from', ja): "北風"
 *  - TO 관행 ('to', en): "S wind" (남쪽으로 가는 바람)
 *  - TO 관행 ('to', ko): "남풍" (남쪽으로 가는 바람)
 */
export function formatWindDirectionSi(
  siFromDeg: number,
  locale?: UiLocale,
  convention?: DirectionConvention
): string {
  const loc = locale ?? getCachedAppConfig().uiLocale ?? 'ko';
  const conv = convention ?? getActiveUnitPreset().windDirectionConvention;
  const displayDeg = windDirectionFromSi(siFromDeg, conv);
  const dir = formatCompass16(displayDeg, loc);
  if (loc === 'ja') return `${dir}風`;
  if (loc === 'en') return `${dir} wind`;
  return `${dir}풍`;
}

/**
 * 내부 SI 조류 방향(TO)을 현재 국가/사용자 방향 관행('to' | 'from')과 언어에 맞춰 표기
 */
export function formatCurrentDirectionSi(
  siToDeg: number,
  locale?: UiLocale,
  convention?: DirectionConvention
): string {
  const loc = locale ?? getCachedAppConfig().uiLocale ?? 'ko';
  const conv = convention ?? getActiveUnitPreset().currentDirectionConvention;
  const displayDeg = currentDirectionFromSi(siToDeg, conv);
  const table: Record<UiLocale, string[]> = {
    ko: ['북류', '북동류', '동류', '남동류', '남류', '남서류', '서류', '북서류'],
    ja: ['北流', '北東流', '東流', '南東流', '南流', '南西流', '西流', '北西流'],
    en: ['N flow', 'NE flow', 'E flow', 'SE flow', 'S flow', 'SW flow', 'W flow', 'NW flow'],
  };
  const idx = Math.round(displayDeg / 45) % 8;
  return table[loc][idx];
}

export function getWindUnitLabel(unit?: WindUnit): string {
  const u = unit ?? getActiveUnitPreset().windUnit;
  if (u === 'knot') return 'kt';
  if (u === 'kmh') return 'km/h';
  if (u === 'mph') return 'mph';
  return 'm/s';
}

export function getCurrentUnitLabel(unit?: CurrentUnit): string {
  const u = unit ?? getActiveUnitPreset().currentUnit;
  if (u === 'knot') return 'kt';
  if (u === 'cms') return 'cm/s';
  return 'm/s';
}

export function getDepthUnitLabel(unit?: DepthUnit): string {
  return (unit ?? getActiveUnitPreset().depthUnit) === 'ft' ? 'ft' : 'm';
}

export function getTempUnitLabel(unit?: TempUnit): string {
  return (unit ?? getActiveUnitPreset().tempUnit) === 'F' ? '°F' : '°C';
}
