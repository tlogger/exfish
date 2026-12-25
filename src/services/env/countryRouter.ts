import { isKoreanCoord } from '../../utils/tideEngine';
import type { EnvCountryCode } from './types';

/** 좌표가 일본 영해(홋카이도~규슈~오키나와·이시가키) 범위 내인지 판별 */
export function isJapanCoord(lat: number, lng: number): boolean {
  if (isKoreanCoord(lat, lng)) return false;
  return lat >= 23.5 && lat <= 46.5 && lng >= 122.5 && lng <= 146.5;
}

/** 좌표가 미국 본토·알래스카·하와이 범위 내인지 판별 */
export function isUsCoord(lat: number, lng: number): boolean {
  const isContiguousUs = lat >= 24.0 && lat <= 49.5 && lng >= -125.5 && lng <= -66.5;
  const isHawaii = lat >= 18.5 && lat <= 22.5 && lng >= -161.0 && lng <= -154.0;
  const isAlaska = lat >= 51.0 && lat <= 71.5 && lng >= -179.0 && lng <= -129.5;
  return isContiguousUs || isHawaii || isAlaska;
}

/** 좌표가 호주 범위 내인지 판별 */
export function isAustraliaCoord(lat: number, lng: number): boolean {
  return lat >= -44.5 && lat <= -9.5 && lng >= 112.0 && lng <= 155.0;
}

/**
 * 명시된 countryCode가 있으면 최우선 사용하고,
 * 미지정 시 좌표 기반으로 국가 프로바이더 코드(KR / JP / US / AU / GLOBAL)를 자동 결정합니다.
 */
export function resolveEnvCountry(
  lat: number,
  lng: number,
  explicitCountry?: EnvCountryCode
): EnvCountryCode {
  if (explicitCountry) return explicitCountry;
  if (isKoreanCoord(lat, lng)) return 'KR';
  if (isJapanCoord(lat, lng)) return 'JP';
  if (isUsCoord(lat, lng)) return 'US';
  if (isAustraliaCoord(lat, lng)) return 'AU';
  return 'GLOBAL';
}
