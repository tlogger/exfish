import { getKhoaTideForecast } from '../../../utils/tideService';
import { fetchMarineData, fetchWeatherData } from '../../../utils/weatherApi';
import type { CountryEnvProvider, UnifiedEnvironmentResult } from '../types';

/**
 * 대한민국(KR) 표준 프로바이더
 * - 조석: 국립해양조사원(KHOA SWTC / OpenAPI) 최우선 -> 조화상수 폴백
 * - 환경: KHOA 실측 수온·ROMS 해류 + Open-Meteo ECMWF IFS 9km 융합
 */
export const krEnvProvider: CountryEnvProvider = {
  countryCode: 'KR',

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
      providerCountry: 'KR',
      sources: {
        weather: weather.isObserved ? 'KHOA_OBS+ECMWF_IFS' : 'OPENMETEO_ECMWF_IFS',
        marine: marine.isObservedTemp || marine.isRomsCurrent ? 'KHOA_ROMS_OBS+OPENMETEO' : 'OPENMETEO_MARINE',
      },
    };
  },
};
