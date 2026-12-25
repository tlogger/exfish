import { describe, it, expect } from 'vitest';
import {
  calculateEnvironmentScore,
  calculateFishingCondition,
  build12HourConditionForecast,
  findTopGoldenWindows48h,
  type EnvironmentScoreBreakdown,
} from './fishingCondition';
import type { BiteScoreBreakdown, FishingSpot, MarineData, TideDayInfo, WeatherData } from '../types';

const baseSpot: FishingSpot = {
  id: 'fc-spot',
  user_id: 'u1',
  author_name: 'tester',
  is_public: true,
  name: '서해 방파제',
  spot_type: 'BREAKWATER',
  lat: 36.6,
  lng: 126.2,
  directions: '',
  photo_urls: [],
  fishing_methods: ['LURE'],
  target_species: ['우럭', '광어'],
  casting_start_deg: 250,
  casting_end_deg: 290, // center 270 (West)
  created_at: '2026-11-30T00:00:00Z',
};

const calmWeather: WeatherData = {
  temp: 16,
  apparentTemp: 15,
  humidity: 60,
  weatherCode: 0,
  weatherText: '맑음',
  windSpeed: 2.0,
  windDirection: 90, // blowing from East -> vector 270 (TAILWIND)
  windGust: 3.0,
  hourly: { time: [], temp: [], windSpeed: [], windDirection: [], windGust: [], pop: [] },
};

const calmMarine: MarineData = {
  seaSurfaceTemp: 16.5,
  waveHeight: 0.3,
  waveDirection: 270,
  wavePeriod: 5.0,
  currentVelocity: 0.2,
  currentDirection: 90,
};

const baseTide: TideDayInfo = {
  lunarDateStr: '음력 5일',
  mulNumber: 8,
  mulText: '8물',
  sunrise: '07:05',
  sunset: '17:25',
  dawn: '06:35',
  dusk: '17:55',
  highTides: [{ time: '09:00', height: 600 }],
  lowTides: [{ time: '15:00', height: 150 }],
  hourlyCurve: Array.from({ length: 24 }, (_, h) => ({
    hour: h,
    timeStr: `${String(h).padStart(2, '0')}:00`,
    height: 400,
    stateText: h % 6 === 0 ? '물돌이(정조)' : '들물',
    normalizedSlope: h % 6 === 0 ? 0.1 : 0.7,
    isFeedingTime: h === 16,
  })),
  hourly72Curve: [],
  threeDays: [],
};

const makeBite = (totalScore: number): BiteScoreBreakdown => ({
  totalScore,
  mulScore: 20,
  windScore: 25,
  tempScore: 25,
  timeScore: 20,
  windRelation: '등바람 (최적)',
  verdict: '양호',
  topSpecies: {
    speciesName: '우럭',
    score: totalScore,
    verdict: '좋음',
    activityMatch: '활발',
    tempMatch: '적정',
  },
});

describe('fishingCondition engine', () => {
  it('evaluates wind classes, 0/360 wrap-around arc, NO_ARC fallback, and post-gust non-negative clamp', () => {
    // 0/360 wrap-around arc (350..10 -> center 0 North). Wind from South (180 -> vector 0 = TAILWIND)
    const northSpot = { ...baseSpot, casting_start_deg: 350, casting_end_deg: 10 };
    const tailRes = calculateEnvironmentScore(
      northSpot,
      { windSpeed: 4.5, windDirection: 180, windGust: 5.0 },
      calmMarine
    );
    expect(tailRes.windClass).toBe('TAILWIND');
    expect(tailRes.windScore).toBe(100);

    // Headwind 6m/s -> casting near impossible (windScore = 10, isHazardOverride = true)
    const headRes = calculateEnvironmentScore(
      northSpot,
      { windSpeed: 6.0, windDirection: 0, windGust: 7.0 },
      calmMarine
    );
    expect(headRes.windClass).toBe('HEADWIND');
    expect(headRes.windScore).toBe(10);
    expect(headRes.isHazardOverride).toBe(true);
    expect(headRes.totalScore).toBeLessThanOrEqual(35);

    // Extreme gust >= 11m/s must clamp windScore >= 0 (never negative)
    const gustRes = calculateEnvironmentScore(
      northSpot,
      { windSpeed: 9.0, windDirection: 0, windGust: 18.0 },
      calmMarine
    );
    expect(gustRes.windScore).toBe(0);
    expect(gustRes.totalScore).toBeGreaterThanOrEqual(0);

    // NO_ARC uses CROSSWIND curve (5m/s -> 40) and local label '방향 미설정'
    const noArcSpot = { casting_directions: [] };
    const noArcRes = calculateEnvironmentScore(
      noArcSpot,
      { windSpeed: 5.0, windDirection: 0, windGust: 5.0 },
      calmMarine
    );
    expect(noArcRes.windClass).toBe('NO_ARC');
    expect(noArcRes.windLabel).toBe('방향 미설정');
    expect(noArcRes.windScore).toBe(40);
  });

  it('enforces non-monotonicity-safe hazard floor override and dominantPenalty', () => {
    // wave = 1.49m, period = 5.0 -> energy = 11.1, rawWave = 1, minAxis + 25 = 26 (isHazard = false)
    const preHazard = calculateEnvironmentScore(
      baseSpot,
      calmWeather,
      { ...calmMarine, waveHeight: 1.49, wavePeriod: 5.0 }
    );
    expect(preHazard.isHazardOverride).toBe(false);
    expect(preHazard.totalScore).toBe(26);
    expect(preHazard.dominantPenalty).toBe('WAVE');

    // wave = 1.50m -> rawWave = 0, isHazard = true -> totalScore = 25 (monotonically <= 26!)
    const atHazard = calculateEnvironmentScore(
      baseSpot,
      calmWeather,
      { ...calmMarine, waveHeight: 1.5, wavePeriod: 5.0 }
    );
    expect(atHazard.isHazardOverride).toBe(true);
    expect(atHazard.totalScore).toBe(25);

    // Severe swell 2.2m / 11s on calm wind/current must be capped <= 35
    const dangerSwell = calculateEnvironmentScore(
      baseSpot,
      calmWeather,
      { ...calmMarine, waveHeight: 2.2, wavePeriod: 11.0 }
    );
    expect(dangerSwell.isHazardOverride).toBe(true);
    expect(dangerSwell.totalScore).toBeLessThanOrEqual(35);

    // Current velocity boundaries: 0.35 -> 100, 1.0 -> 15
    const curOk = calculateEnvironmentScore(baseSpot, calmWeather, { ...calmMarine, currentVelocity: 0.35 });
    const curFast = calculateEnvironmentScore(baseSpot, calmWeather, { ...calmMarine, currentVelocity: 1.0 });
    expect(curOk.currentScore).toBe(100);
    expect(curOk.dominantPenalty).toBe('NONE');
    expect(curFast.currentScore).toBe(15);
    expect(curFast.dominantPenalty).toBe('CURRENT');
  });

  it('applies monotonic smoothstep cap across env 35..50 and assigns grades', () => {
    const makeEnv = (totalScore: number): EnvironmentScoreBreakdown => ({
      totalScore,
      windScore: totalScore,
      waveScore: totalScore,
      currentScore: totalScore,
      weatherScore: 100,
      rainPenalty: 0,
      tempComfortPenalty: 0,
      windClass: 'TAILWIND',
      windLabel: '등바람',
      dominantPenalty: totalScore >= 75 ? 'NONE' : 'WIND',
      isHazardOverride: totalScore <= 35,
      windSpeedMs: 3.0,
      windGustMs: 4.0,
      waveHeightM: 0.4,
      wavePeriodS: 5.0,
      currentVelocityMs: 0.2,
    });

    const bite100 = makeBite(100);
    const s35 = calculateFishingCondition(makeEnv(35), bite100);
    const s39 = calculateFishingCondition(makeEnv(39), bite100);
    const s40 = calculateFishingCondition(makeEnv(40), bite100);
    const s45 = calculateFishingCondition(makeEnv(45), bite100);
    const s50 = calculateFishingCondition(makeEnv(50), bite100);

    expect(s35.conditionScore).toBe(45);
    expect(s35.isCapped).toBe(true);
    expect(s39.conditionScore).toBeLessThanOrEqual(s40.conditionScore);
    expect(s40.conditionScore).toBeLessThanOrEqual(s45.conditionScore);
    expect(s45.conditionScore).toBeLessThanOrEqual(s50.conditionScore);
    expect(s50.conditionScore).toBe(75);
    expect(s50.isCapped).toBe(false);
    expect(s50.grade).toBe('출조 추천');
  });

  it('handles 12h forecast midnight crossing, unpadded "0:00" fallback, empty hourly72Curve, and marine=null', () => {
    expect(build12HourConditionForecast(baseSpot, calmWeather, null, baseTide)).toEqual([]);

    const lateNight = new Date('2026-11-30T22:00:00+09:00');
    const unpaddedTimes = Array.from({ length: 24 }, (_, i) => `${i}:00`);
    const fallbackWeather: WeatherData = {
      ...calmWeather,
      hourly: {
        time: unpaddedTimes,
        temp: unpaddedTimes.map(() => 15),
        windSpeed: unpaddedTimes.map((_, i) => (i === 0 ? 8.0 : 2.0)),
        windDirection: unpaddedTimes.map(() => 270), // headwind
        windGust: unpaddedTimes.map(() => 9.0),
        pop: unpaddedTimes.map(() => 0),
      },
    };
    const fallbackMarine: MarineData = {
      ...calmMarine,
      hourly: {
        time: unpaddedTimes,
        seaSurfaceTemp: unpaddedTimes.map(() => 16),
        waveHeight: unpaddedTimes.map(() => 0.4),
        currentVelocity: unpaddedTimes.map(() => 0.3),
        currentDirection: unpaddedTimes.map(() => 90),
      },
    };

    const points = build12HourConditionForecast(
      baseSpot,
      fallbackWeather,
      fallbackMarine,
      baseTide,
      ['우럭'],
      lateNight
    );
    expect(points).toHaveLength(24);
    expect(points[0].hourLabel).toBe('11/30 22시');
    expect(points[2].hourLabel).toBe('12/1 00시'); // +2h from 22:00 -> midnight
    expect(points[2].condition.environment.windSpeedMs).toBe(8.0);
  });

  it('finds Top-3 48h golden windows ranked by combined condition score (excluding storm hours)', () => {
    const baseTime = new Date('2026-11-14T06:00:00+09:00');
    const times = Array.from({ length: 48 }, (_, i) => {
      const d = new Date(baseTime.getTime() + i * 3600 * 1000);
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, '0');
      const day = String(d.getDate()).padStart(2, '0');
      const h = String(d.getHours()).padStart(2, '0');
      return `${y}-${m}-${day}T${h}:00`;
    });

    const weather48: WeatherData = {
      ...calmWeather,
      windSpeed: 11.0,
      windGust: 15.0,
      hourly: {
        time: times,
        temp: times.map(() => 16),
        windSpeed: times.map((_, i) => (i === 10 || i === 22 || i === 34 ? 2.0 : 11.0)),
        windDirection: times.map(() => 270),
        windGust: times.map((_, i) => (i === 10 || i === 22 || i === 34 ? 3.0 : 15.0)),
        pop: times.map(() => 10),
      },
    };
    const marine48: MarineData = {
      ...calmMarine,
      waveHeight: 1.8,
      hourly: {
        time: times,
        seaSurfaceTemp: times.map(() => 16.5),
        waveHeight: times.map((_, i) => (i === 10 || i === 22 || i === 34 ? 0.3 : 1.8)),
        wavePeriod: times.map(() => 5.0),
        currentVelocity: times.map(() => 0.3),
        currentDirection: times.map(() => 90),
      },
    };
    const tide48: TideDayInfo = {
      ...baseTide,
      hourly72Curve: times.map((_, i) => ({
        hour: 6 + i,
        timeStr: `${String((6 + i) % 24).padStart(2, '0')}:00`,
        height: 400,
        stateText: i % 6 === 0 ? '물돌이(정조)' : '들물',
        normalizedSlope: i % 6 === 0 ? 0.1 : 0.7,
        isFeedingTime: i === 10 || i === 22,
      })),
    };

    const windows = findTopGoldenWindows48h(baseSpot, weather48, marine48, tide48, ['우럭'], baseTime);
    expect(windows).toHaveLength(3);
    expect(windows.map((w) => w.offsetHours).sort((a, b) => a - b)).toEqual([10, 22, 34]);
  });

  it('penalizes rain, thunderstorm hazard, and extreme cold/hot apparent temperature', () => {
    const clearEnv = calculateEnvironmentScore(baseSpot, calmWeather, calmMarine);
    expect(clearEnv.weatherScore).toBe(100);
    expect(clearEnv.totalScore).toBeGreaterThanOrEqual(95);

    // 보통 비 (WMO 63 -> rainPenalty 25 -> weatherScore 75 -> totalScore 감소)
    const rainEnv = calculateEnvironmentScore(
      baseSpot,
      { ...calmWeather, weatherCode: 63, pop: 85 },
      calmMarine
    );
    expect(rainEnv.rainPenalty).toBe(25);
    expect(rainEnv.weatherScore).toBe(75);
    expect(rainEnv.totalScore).toBeLessThan(clearEnv.totalScore);

    // 뇌우 (WMO 95 -> rainPenalty 45 + isHazardOverride = true -> <= 35)
    const thunderEnv = calculateEnvironmentScore(
      baseSpot,
      { ...calmWeather, weatherCode: 95 },
      calmMarine
    );
    expect(thunderEnv.isHazardOverride).toBe(true);
    expect(thunderEnv.totalScore).toBeLessThanOrEqual(35);

    // 영하 체감기온 (-4°C -> tempComfortPenalty 35)
    const coldEnv = calculateEnvironmentScore(
      baseSpot,
      { ...calmWeather, temp: 0, apparentTemp: -4 },
      calmMarine
    );
    expect(coldEnv.tempComfortPenalty).toBe(35);
    expect(coldEnv.totalScore).toBeLessThan(clearEnv.totalScore);

    // 폭염 체감기온 (36°C -> tempComfortPenalty 34)
    const hotEnv = calculateEnvironmentScore(
      baseSpot,
      { ...calmWeather, temp: 33, apparentTemp: 36 },
      calmMarine
    );
    expect(hotEnv.tempComfortPenalty).toBe(34);
    expect(hotEnv.totalScore).toBeLessThan(clearEnv.totalScore);
  });
});
