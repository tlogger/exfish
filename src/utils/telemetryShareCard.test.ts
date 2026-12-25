import { describe, it, expect } from 'vitest';
import { buildTelemetrySharePayload } from './telemetryShareCard';
import type { FishingSpot, MarineData, WeatherData } from '../types';

const privateSpot: FishingSpot = {
  id: 'secret-spot-uuid-999',
  user_id: 'local-user',
  author_name: 'Me',
  is_public: false,
  name: 'Secret Honeycomb Reef',
  spot_type: 'ROCK',
  lat: 35.6167,
  lng: 139.8396,
  directions: '',
  photo_urls: [],
  fishing_methods: ['LURE'],
  target_species: ['シーバス'],
  best_tides: ['ALL'],
  best_times: ['DAWN'],
  description: '',
  created_at: '2026-11-01T00:00:00Z',
};

const weather: WeatherData = {
  temp: 18,
  apparentTemp: 17,
  humidity: 60,
  weatherCode: 1,
  weatherText: 'Clear',
  windSpeed: 3.4,
  windDirection: 180,
  windGust: 5.0,
  hourly: { time: [], temp: [], windSpeed: [], windDirection: [], windGust: [], pop: [] },
};

const marine: MarineData = {
  seaSurfaceTemp: 19.2,
  waveHeight: 0.5,
  waveDirection: 180,
  wavePeriod: 6,
  currentVelocity: 0.35,
  currentDirection: 90,
};

describe('telemetryShareCard GPS masking & plain-language output', () => {
  it('masks spot name, spot id, coordinates, and ?spot= link on private spots', () => {
    const payload = buildTelemetrySharePayload({
      spot: privateSpot,
      weather,
      marine,
      conditionGrade: 'GO',
      conditionScore: 84,
      biteScore: 79,
      locale: 'ja',
      hideRegionName: true,
    });

    expect(payload.isMasked).toBe(true);
    expect(payload.shareUrl).toBeUndefined();

    const combined = `${payload.filename} ${payload.dialogTitle} ${payload.headline} ${payload.shareText}`;
    expect(combined).not.toContain('Secret Honeycomb Reef');
    expect(combined).not.toContain('secret-spot-uuid-999');
    expect(combined).not.toContain('35.6167');
    expect(combined).not.toContain('139.8396');
    expect(combined).not.toContain('?spot=');
    expect(combined).not.toContain('U_crit');
    expect(combined).not.toContain('Lee Shore');
  });

  it('preserves ?spot= deep link and spot name on public/reference spots', () => {
    const publicSpot: FishingSpot = { ...privateSpot, is_public: true, name: 'Wakasu Pier' };
    const payload = buildTelemetrySharePayload({
      spot: publicSpot,
      weather,
      marine,
      conditionGrade: 'CAUTION',
      conditionScore: 68,
      locale: 'en',
    });

    expect(payload.isMasked).toBe(false);
    expect(payload.headline).toBe('Wakasu Pier');
    expect(payload.shareUrl).toBe('https://exfish.vercel.app/?spot=secret-spot-uuid-999');
  });
});
