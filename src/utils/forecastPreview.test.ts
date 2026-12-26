import { describe, it, expect } from 'vitest';
import { resolveForecastAtOffset } from './forecastPreview';
import { calculateTideDay } from './tideEngine';
import type { MarineData, WeatherData } from '../types';

const mockWeather: WeatherData = {
  temp: 10,
  apparentTemp: 8,
  humidity: 60,
  weatherCode: 0,
  weatherText: '맑음 ☀️',
  windSpeed: 3.0,
  windDirection: 90,
  windGust: 4.5,
  pressureHpa: 1015,
  hourly: {
    time: [
      '2026-12-26T09:00',
      '2026-12-26T10:00',
      '2026-12-26T14:00',
      '2026-12-27T02:00',
    ],
    temp: [9, 10, 14, 5],
    windSpeed: [2.5, 3.0, 9.5, 6.2],
    windDirection: [80, 90, 270, 315],
    windGust: [3.5, 4.5, 12.0, 8.0],
    pop: [0, 0, 20, 10],
    weatherCode: [0, 0, 2, 1],
    pressureHpa: [1016, 1015, 1008, 1011],
  },
};

const mockMarine: MarineData = {
  seaSurfaceTemp: 14.0,
  waveHeight: 0.4,
  waveDirection: 180,
  wavePeriod: 5,
  currentVelocity: 0.2,
  currentDirection: 90,
  hourly: {
    time: [
      '2026-12-26T09:00',
      '2026-12-26T10:00',
      '2026-12-26T14:00',
      '2026-12-27T02:00',
    ],
    seaSurfaceTemp: [14.0, 14.0, 14.8, 13.5],
    waveHeight: [0.4, 0.4, 1.2, 0.8],
    wavePeriod: [5, 5, 7, 6],
    currentVelocity: [0.2, 0.2, 0.85, 0.55],
    currentDirection: [90, 90, 240, 180],
  },
};

describe('resolveForecastAtOffset', () => {
  const baseNow = new Date(2026, 11, 26, 10, 0, 0); // 2026-12-26 10:00 local
  const mockTide = calculateTideDay(35.1, 129.04, baseNow);

  it('hourOffset === 0이면 원본 weather/marine/tide 참조를 그대로 반환한다', () => {
    const res = resolveForecastAtOffset(mockWeather, mockMarine, mockTide, { lat: 35.1, lng: 129.04 }, 0, 'ko', baseNow);
    expect(res.weather).toBe(mockWeather);
    expect(res.marine).toBe(mockMarine);
    expect(res.tide).toBe(mockTide);
  });

  it('당일 +4h 이동 시 해당 시각의 풍속·풍향·유속·유향·기압 및 조위 isCurrent 커서를 동기화한다', () => {
    const res = resolveForecastAtOffset(mockWeather, mockMarine, mockTide, { lat: 35.1, lng: 129.04 }, 4, 'ko', baseNow);
    expect(res.weather?.windSpeed).toBe(9.5);
    expect(res.weather?.windDirection).toBe(270);
    expect(res.weather?.pressureHpa).toBe(1008);
    expect(res.marine?.currentVelocity).toBe(0.85);
    expect(res.marine?.currentDirection).toBe(240);
    const activeTidePt = res.tide?.hourlyCurve.find((p) => p.isCurrent);
    expect(activeTidePt?.hour).toBe(14);
    expect(activeTidePt?.height).toBe(mockTide.hourlyCurve.find((p) => p.hour === 14)?.height);
  });

  it('자정을 넘어 +16h(익일 02:00) 이동 시 익일 조위 곡선을 계산하고 02시에 isCurrent를 표시한다', () => {
    const res = resolveForecastAtOffset(mockWeather, mockMarine, mockTide, { lat: 35.1, lng: 129.04 }, 16, 'ko', baseNow);
    expect(res.weather?.windSpeed).toBe(6.2);
    expect(res.weather?.windDirection).toBe(315);
    expect(res.marine?.currentVelocity).toBe(0.55);
    const activeTidePt = res.tide?.hourlyCurve.find((p) => p.isCurrent);
    expect(activeTidePt?.hour).toBe(2);
    expect(res.tide?.lunarDateStr).not.toBe(mockTide.lunarDateStr);
  });
});
