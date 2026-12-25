import type { MarineData, WeatherData } from '../../types';
import type { KhoaTideForecastResult } from '../../utils/tideService';

export type EnvCountryCode = 'KR' | 'JP' | 'US' | 'AU' | 'GLOBAL';

export interface TideFetchOptions {
  /** 국가 코드를 명시하면 좌표 자동 판별을 건너뛰고 해당 국가 프로바이더를 직접 선택 */
  countryCode?: EnvCountryCode;
}

export interface EnvironmentFetchOptions {
  /** 국가 코드를 명시하면 해당 국가 전용 환경 프로바이더를 직접 선택 */
  countryCode?: EnvCountryCode;
  /** 예보 일수 (1~7, 기본 4일) */
  forecastDays?: number;
}

export interface UnifiedEnvironmentResult {
  weather: WeatherData;
  marine: MarineData;
  providerCountry: EnvCountryCode;
  sources: {
    weather: string;
    marine: string;
  };
}

export interface CountryEnvProvider {
  readonly countryCode: EnvCountryCode;
  getTideForecast(lat: number, lng: number, baseDate?: Date): Promise<KhoaTideForecastResult>;
  getEnvironmentData(lat: number, lng: number, options?: { forecastDays?: number }): Promise<UnifiedEnvironmentResult>;
}
