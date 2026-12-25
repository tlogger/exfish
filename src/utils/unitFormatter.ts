import type { CurrentUnit, WindUnit } from '../types';
import type { DepthUnit, TempUnit, UiLocale, WeightUnit } from '../core/config/countryManifest';
import {
  formatCurrentSi,
  formatDepthSi,
  formatDistanceSi,
  formatTempSi,
  formatWeightSi,
  formatWindSi,
} from '../core/units/siBoundary';

export function formatWind(valMs: number, unit?: WindUnit): string {
  return formatWindSi(valMs, unit);
}

export function formatCurrent(valMs: number, unit?: CurrentUnit): string {
  return formatCurrentSi(valMs, unit);
}

export function formatWeight(grams: number, unit?: WeightUnit, locale?: UiLocale): string {
  return formatWeightSi(grams, unit, locale);
}

export function formatDepth(meters: number, unit?: DepthUnit): string {
  return formatDepthSi(meters, unit, 1);
}

export function formatDistance(meters: number, unit?: DepthUnit): string {
  return formatDistanceSi(meters, unit);
}

export function formatTemp(celsius: number, unit?: TempUnit): string {
  return formatTempSi(celsius, unit, true);
}

/** 일본 전통 봉돌/구멍찌 호수(00·B·3B·1号) → 그램(g) 환산표 */
export const JAPAN_SINKER_GRAMS: Record<string, number> = {
  '00': 0,
  G2: 0.31,
  B: 0.55,
  '2B': 0.75,
  '3B': 0.95,
  '4B': 1.2,
  '5B': 1.85,
  '1号': 3.75,
  '2号': 7.5,
  '3号': 11.25,
  '5号': 18.75,
};
