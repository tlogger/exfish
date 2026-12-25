import { describe, it, expect } from 'vitest';
import {
  estimateTargetWaterTemp,
  calculateSmoothTempScore,
  aggregateSpeciesBiteScore,
  calculateBiteScore,
} from './biteScore';
import type { FishingSpot, WeatherData, MarineData, TideDayInfo } from '../types';

describe('biteScore temperature and ecological scoring', () => {
  it('correctly applies bottom layer temperature buffer during summer and winter', () => {
    // Summer (August, month 8): Surface temp 25°C, depth 15m (12m effective -> -3.0°C)
    const summer = estimateTargetWaterTemp(25.0, 'BOTTOM', 15.0, 8);
    expect(summer.isBottomCorrected).toBe(true);
    expect(summer.effectiveTemp).toBeLessThan(25.0);
    expect(summer.effectiveTemp).toBeCloseTo(22.0, 0.5);

    // Winter (January, month 1): Surface temp 6°C, depth 15m -> bottom is slightly warmer (+1.2°C)
    const winter = estimateTargetWaterTemp(6.0, 'BOTTOM', 15.0, 1);
    expect(winter.isBottomCorrected).toBe(true);
    expect(winter.effectiveTemp).toBeGreaterThan(6.0);

    // Surface fish (SURFACE/MID): No bottom correction
    const pelagic = estimateTargetWaterTemp(22.0, 'MID', 15.0, 8);
    expect(pelagic.isBottomCorrected).toBe(false);
    expect(pelagic.effectiveTemp).toBe(22.0);
  });

  it('calculates strict non-linear metabolic temperature score and hard-caps survival limits', () => {
    const tempRange = { min: 10, optMin: 15, optMax: 20, max: 25 };

    // Optimal zone: 30 points
    const optimal = calculateSmoothTempScore(17.5, tempRange);
    expect(optimal.score).toBe(30);
    expect(optimal.isStress).toBe(false);

    // Mid-boundary (lin = 0.5 -> ratio = 0.5^1.8 ≈ 0.287 -> ~9 pts, strictly attenuated)
    const subOpt = calculateSmoothTempScore(12.5, tempRange);
    expect(subOpt.score).toBeGreaterThan(0);
    expect(subOpt.score).toBeLessThan(15);

    // Severe stress (<= min): 0 points & isStress = true
    const atMin = calculateSmoothTempScore(10.0, tempRange);
    expect(atMin.score).toBe(0);
    expect(atMin.isStress).toBe(true);

    const frozen = calculateSmoothTempScore(5.0, tempRange);
    expect(frozen.score).toBe(0);
    expect(frozen.isStress).toBe(true);
  });

  it('attenuates summer bottom cooling in WEST tidal mixing zone', () => {
    const eastSummer = estimateTargetWaterTemp(26.0, 'BOTTOM', 18.0, 8, 'EAST');
    const westSummer = estimateTargetWaterTemp(26.0, 'BOTTOM', 18.0, 8, 'WEST');
    expect(westSummer.effectiveTemp).toBeGreaterThan(eastSummer.effectiveTemp);
  });

  it('caps nocturnal species (우럭) daytime bite score in shallow (<15m) water and allows deep (>=15m) daytime feeding', () => {
    const noonTime = new Date(2025, 4, 15, 12, 30, 0);
    const mockSpot: FishingSpot = {
      id: 'spot-rockfish',
      user_id: 'u1',
      author_name: 'tester',
      is_public: true,
      name: '테스트 방파제',
      lat: 35.87,
      lng: 126.5,
      spot_type: 'SEAWALL',
      directions: '',
      photo_urls: [],
      fishing_methods: ['LURE'],
      target_species: ['우럭'],
      created_at: '2026-11-14T00:00:00Z',
    };
    const mockWeather: WeatherData = {
      temp: 18,
      apparentTemp: 17,
      humidity: 60,
      pressureHpa: 1015,
      weatherCode: 0,
      weatherText: '맑음',
      windSpeed: 6.0,
      windDirection: 180,
      windGust: 7.0,
      hourly: {
        time: [],
        temp: [],
        windSpeed: [],
        windDirection: [],
        windGust: [],
        pop: [],
      },
    };
    const mockMarine: MarineData = {
      seaSurfaceTemp: 15.0,
      waveHeight: 0.3,
      waveDirection: 180,
      wavePeriod: 4,
      currentVelocity: 0.3,
      currentDirection: 90,
    };
    const mockTide: TideDayInfo = {
      lunarDateStr: '음력 8일',
      mulNumber: 1,
      mulText: '1물',
      sunrise: '05:30',
      sunset: '19:30',
      dawn: '05:00',
      dusk: '20:00',
      highTides: [{ time: '09:00', height: 550 }],
      lowTides: [{ time: '15:00', height: 150 }],
      hourlyCurve: [
        {
          hour: 12,
          timeStr: '12:00',
          height: 350,
          stateText: '날물',
          normalizedSlope: 0.5,
          isFeedingTime: false,
        },
      ],
      hourly72Curve: [],
      threeDays: [],
    };

    const shallowDay = calculateBiteScore(mockSpot, mockWeather, mockMarine, mockTide, ['우럭'], noonTime, 5.0);
    expect(shallowDay.speciesScores?.[0].score).toBeLessThanOrEqual(20);
    expect(shallowDay.totalScore).toBeLessThanOrEqual(20);

    const deepDay = calculateBiteScore(mockSpot, mockWeather, mockMarine, mockTide, ['우럭'], noonTime, 18.0);
    expect(deepDay.speciesScores?.[0].score).toBeGreaterThan(50);
    expect(deepDay.totalScore).toBeGreaterThan(45);
  });

  it('separates pure ecological score from angler wind/wave penalties, exposes subFactors, and differentiates turbidity by species', () => {
    const spot: FishingSpot = {
      id: 'arc-spot',
      user_id: 'u1',
      author_name: 'tester',
      is_public: true,
      name: '방파제 테스트',
      spot_type: 'BREAKWATER',
      lat: 35.8,
      lng: 126.5,
      directions: '',
      photo_urls: [],
      fishing_methods: ['LURE'],
      target_species: ['감성돔', '무늬오징어'],
      casting_start_deg: 250,
      casting_end_deg: 290, // cast West (270 deg)
      created_at: '2026-10-15T00:00:00Z',
    };
    const evening = new Date('2026-10-15T17:30:00+09:00');
    const calmTide: TideDayInfo = {
      lunarDateStr: '음력 8일',
      mulNumber: 1,
      mulText: '1물',
      sunrise: '06:30',
      sunset: '17:50',
      dawn: '06:00',
      dusk: '18:20',
      highTides: [{ time: '18:00', height: 500 }],
      lowTides: [{ time: '12:00', height: 200 }],
      hourlyCurve: [{ hour: 17, timeStr: '17:00', height: 420, stateText: '들물', normalizedSlope: 0.4, isFeedingTime: true }],
      hourly72Curve: [],
      threeDays: [],
    };
    const springTide: TideDayInfo = { ...calmTide, mulNumber: 8, mulText: '8물' };

    const baseWeather: WeatherData = {
      temp: 19,
      apparentTemp: 19,
      humidity: 60,
      weatherCode: 0,
      weatherText: '맑음',
      windSpeed: 6.0,
      windDirection: 90, // blowing from East -> vector 270 (tailwind)
      windGust: 7.0,
      hourly: { time: [], temp: [], windSpeed: [], windDirection: [], windGust: [], pop: [] },
    };
    const headwindWeather: WeatherData = { ...baseWeather, windDirection: 270 }; // blowing from West -> vector 90 (headwind)
    const calmMarine: MarineData = { seaSurfaceTemp: 19, waveHeight: 0.4, waveDirection: 270, wavePeriod: 5, currentVelocity: 0.25, currentDirection: 180 };
    const highWaveMarine: MarineData = { ...calmMarine, waveHeight: 1.9 };

    const tailwindRes = calculateBiteScore(spot, baseWeather, calmMarine, calmTide, ['감성돔'], evening);
    const headwindRes = calculateBiteScore(spot, headwindWeather, calmMarine, calmTide, ['감성돔'], evening);
    expect(headwindRes.totalScore).toBe(tailwindRes.totalScore);
    expect(tailwindRes.topSpeciesSubFactors).toBeDefined();
    expect(tailwindRes.topSpeciesSubFactors?.tempPct).toBeGreaterThanOrEqual(0);
    expect(tailwindRes.topSpeciesSubFactors?.tempPct).toBeLessThanOrEqual(100);
    expect(tailwindRes.topSpeciesSubFactors?.isStrictlyInactive).toBe(false);

    const highWaveRes = calculateBiteScore(spot, headwindWeather, highWaveMarine, calmTide, ['감성돔'], evening);
    expect(highWaveRes.totalScore).toBe(headwindRes.totalScore);

    // Turbidity differentiation: spring tide (8물) vs mid tide (5물) at identical 0.45 m/s current
    const turbidMarine: MarineData = { ...calmMarine, currentVelocity: 0.45 };
    const midTide: TideDayInfo = { ...calmTide, mulNumber: 5, mulText: '5물' };
    const squidTurbid = calculateBiteScore(spot, baseWeather, turbidMarine, springTide, ['무늬오징어'], evening);
    const squidMid = calculateBiteScore(spot, baseWeather, turbidMarine, midTide, ['무늬오징어'], evening);
    expect(squidTurbid.speciesScores?.[0].score).toBeLessThan(squidMid.speciesScores?.[0].score ?? 100);
  });

  it('aggregates composite bite score rationally from target/resident species (e.g. 우럭 90, 광어 80 -> 85)', () => {
    // 2종: 우럭 90점, 광어 80점 -> 산술 평균 85점
    expect(aggregateSpeciesBiteScore([90, 80])).toBe(85);
    // 3종 모두 활성: 상위 3종 평균 -> 80점
    expect(aggregateSpeciesBiteScore([90, 80, 70])).toBe(80);
    // 다어종 포인트에서 휴면 어종(15점)이 섞여도 활성 어종(90, 80) 중심으로 왜곡 방지 -> 85점
    expect(aggregateSpeciesBiteScore([90, 80, 15, 15, 15])).toBe(85);
    // 전 어종 비활성일 경우 그대로 낮은 평균 유지 -> 14점
    expect(aggregateSpeciesBiteScore([15, 12])).toBe(14);
  });

  it('prevents top scores when water temp is outside optimal range (우럭 <10°C, 볼락 15°C vs <12°C)', () => {
    const nightTime = new Date(2026, 11, 25, 22, 0, 0); // Dec 25, 22:00
    const eastSpot: FishingSpot = {
      id: 'spot-east-rock',
      user_id: 'u1',
      author_name: 'tester',
      is_public: true,
      name: '동해 방파제',
      lat: 36.05,
      lng: 129.55,
      spot_type: 'BREAKWATER',
      directions: '',
      photo_urls: [],
      fishing_methods: ['LURE'],
      target_species: ['우럭', '볼락'],
      created_at: '2026-12-25T00:00:00Z',
    };
    const weather: WeatherData = {
      temp: 8,
      apparentTemp: 6,
      humidity: 55,
      pressureHpa: 1018,
      weatherCode: 0,
      weatherText: '맑음',
      windSpeed: 3.0,
      windDirection: 180,
      windGust: 4.0,
      hourly: { time: [], temp: [], windSpeed: [], windDirection: [], windGust: [], pop: [] },
    };
    const tide: TideDayInfo = {
      lunarDateStr: '음력 16일',
      mulNumber: 8,
      mulText: '8물',
      sunrise: '07:20',
      sunset: '17:15',
      highTides: [{ time: '03:00', height: 40 }],
      lowTides: [{ time: '09:30', height: 10 }],
      hourlyCurve: [],
      hourly72Curve: [],
      threeDays: [],
      dawn: '06:50',
      dusk: '17:45',
      feedingTimes: [],
    };
    const baseMarine: MarineData = {
      seaSurfaceTemp: 15.0,
      waveHeight: 0.3,
      waveDirection: 90,
      wavePeriod: 5,
      currentVelocity: 0.3,
      currentDirection: 180,
    };

    // 1. 볼락 at 15°C (East Coast Dec): should be inactive/stress (<= 25)
    const rockfish15 = calculateBiteScore(eastSpot, weather, baseMarine, tide, ['볼락'], nightTime, 5);
    expect(rockfish15.speciesScores?.[0].score).toBeLessThanOrEqual(25);
    expect(rockfish15.speciesScores?.[0].subFactors?.isTempStress).toBe(true);

    // 2. 볼락 at 10°C (< 12°C): should be highly active (>= 85)
    const rockfish10 = calculateBiteScore(eastSpot, weather, { ...baseMarine, seaSurfaceTemp: 10.0 }, tide, ['볼락'], nightTime, 5);
    expect(rockfish10.speciesScores?.[0].score).toBeGreaterThanOrEqual(85);
    expect(rockfish10.speciesScores?.[0].subFactors?.isTempStress).toBe(false);

    // 3. 우럭 at 9.0°C (< 10°C): must NOT be top score (< 75)
    const blackRock9 = calculateBiteScore(eastSpot, weather, { ...baseMarine, seaSurfaceTemp: 9.0 }, tide, ['우럭'], nightTime, 5);
    expect(blackRock9.speciesScores?.[0].score).toBeLessThan(75);

    // 4. 우럭 at 14.0°C (optimal): should be top score (>= 85)
    const blackRock14 = calculateBiteScore(eastSpot, weather, { ...baseMarine, seaSurfaceTemp: 14.0 }, tide, ['우럭'], nightTime, 5);
    expect(blackRock14.speciesScores?.[0].score).toBeGreaterThanOrEqual(85);
  });
});
