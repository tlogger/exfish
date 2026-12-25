import { getKhoaTideForecast } from '../../../utils/tideService';
import { fetchMarineData, fetchWeatherData } from '../../../utils/weatherApi';
import type { CountryEnvProvider, UnifiedEnvironmentResult } from '../types';

/**
 * 미국(US) 표준 프로바이더 (확장 슬롯)
 * - 추후 NOAA CO-OPS(api.tidesandcurrents.noaa.gov, 무료·키리스·JSON) 1순위 연동을 이 모듈에 플러그인
 * - 현재는 Open-Meteo Marine + ECMWF IFS 글로벌 폴백 사용
 */
export const usEnvProvider: CountryEnvProvider = {
  countryCode: 'US',

  async getTideForecast(lat, lng, baseDate = new Date()) {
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
      providerCountry: 'US',
      sources: {
        weather: 'OPENMETEO_ECMWF_IFS',
        marine: 'OPENMETEO_MARINE',
      },
    };
  },
};
