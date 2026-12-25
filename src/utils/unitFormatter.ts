import type { CurrentUnit, WindUnit } from '../types';
import type { DepthUnit, TempUnit, WeightUnit } from '../core/config/countryManifest';

export function formatWind(valMs: number, unit: WindUnit): string {
  switch (unit) {
    case 'knot':
      return `${(valMs * 1.94384).toFixed(1)} kt`;
    case 'kmh':
      return `${(valMs * 3.6).toFixed(1)} km/h`;
    case 'mph':
      return `${(valMs * 2.23694).toFixed(1)} mph`;
    case 'ms':
    default:
      return `${valMs.toFixed(1)} m/s`;
  }
}

export function formatCurrent(valMs: number, unit: CurrentUnit): string {
  switch (unit) {
    case 'knot':
      return `${(valMs * 1.94384).toFixed(1)} kt`;
    case 'cms':
      return `${(valMs * 100).toFixed(0)} cm/s`;
    case 'ms':
    default:
      return `${valMs.toFixed(2)} m/s`;
  }
}

export function formatWeight(grams: number, unit: WeightUnit): string {
  if (unit === 'oz') {
    return `${(grams / 28.3495).toFixed(2)} oz`;
  }
  return grams >= 10 ? `${Math.round(grams)} g` : `${grams.toFixed(1)} g`;
}

export function formatDepth(meters: number, unit: DepthUnit): string {
  if (unit === 'ft') {
    return `${(meters * 3.28084).toFixed(1)} ft`;
  }
  return `${meters.toFixed(1)} m`;
}

export function formatTemp(celsius: number, unit: TempUnit): string {
  if (unit === 'F') {
    return `${((celsius * 9) / 5 + 32).toFixed(1)}°F`;
  }
  return `${celsius.toFixed(1)}°C`;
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
