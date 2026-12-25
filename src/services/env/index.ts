import type { KhoaTideForecastResult } from '../../utils/tideService';
import { resolveEnvCountry } from './countryRouter';
import { globalEnvProvider } from './providers/globalProvider';
import { jpEnvProvider } from './providers/jpProvider';
import { krEnvProvider } from './providers/krProvider';
import { usEnvProvider } from './providers/usProvider';
import type {
  CountryEnvProvider,
  EnvCountryCode,
  EnvironmentFetchOptions,
  TideFetchOptions,
  UnifiedEnvironmentResult,
} from './types';

export type {
  CountryEnvProvider,
  EnvCountryCode,
  EnvironmentFetchOptions,
  TideFetchOptions,
  UnifiedEnvironmentResult,
};
export { resolveEnvCountry, isJapanCoord, isUsCoord, isAustraliaCoord } from './countryRouter';

const PROVIDER_REGISTRY: Record<EnvCountryCode, CountryEnvProvider> = {
  KR: krEnvProvider,
  JP: jpEnvProvider,
  US: usEnvProvider,
  AU: globalEnvProvider,
  GLOBAL: globalEnvProvider,
};

/** 국가 코드에 해당하는 등록 프로바이더 반환 */
export function getEnvProvider(countryCode: EnvCountryCode): CountryEnvProvider {
  return PROVIDER_REGISTRY[countryCode] ?? globalEnvProvider;
}

/**
 * 표준 조석 예보 조회 함수
 * - `options.countryCode`를 명시하면 해당 국가 전용 프로바이더(KR=KHOA, JP=JMA, US=NOAA 슬롯, GLOBAL=Open-Meteo)를 직접 호출
 * - 미지정 시 위경도 좌표 기반으로 국가를 자동 판별해 최적의 무료 공식 서비스를 우선 사용하고 실패 시 Open-Meteo로 폴백
 */
export async function getTideForecast(
  lat: number,
  lng: number,
  baseDate: Date = new Date(),
  options?: TideFetchOptions
): Promise<KhoaTideForecastResult> {
  const country = resolveEnvCountry(lat, lng, options?.countryCode);
  return getEnvProvider(country).getTideForecast(lat, lng, baseDate);
}

/**
 * 표준 기상·해양 환경정보 조회 함수
 * - `options.countryCode`로 국가별 프로바이더를 분리 호출하며, 추후 국가별 무료 관측/예보 API 추가 시 해당 provider 파일만 확장
 */
export async function getEnvironmentData(
  lat: number,
  lng: number,
  options?: EnvironmentFetchOptions
): Promise<UnifiedEnvironmentResult> {
  const country = resolveEnvCountry(lat, lng, options?.countryCode);
  return getEnvProvider(country).getEnvironmentData(lat, lng, {
    forecastDays: options?.forecastDays,
  });
}
