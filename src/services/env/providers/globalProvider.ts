import { getKhoaTideForecast } from '../../../utils/tideService';
import { fetchMarineData, fetchWeatherData } from '../../../utils/weatherApi';
import type { CountryEnvProvider, UnifiedEnvironmentResult } from '../types';

/**
 * 글로벌(GLOBAL / AU / 기타) 기본 폴백 프로바이더
 * - 조석: Open-Meteo sea_level_height_msl -> 오프라인 조화엔진
 * - 환경: Open-Meteo ECMWF IFS 9km + Open-Meteo Marine
 */
export const globalEnvProvider: CountryEnvProvider = {
  countryCode: 'GLOBAL',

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
      providerCountry: 'GLOBAL',
      sources: {
        weather: 'OPENMETEO_ECMWF_IFS',
        marine: 'OPENMETEO_MARINE',
      },
    };
  },
};
