import { describe, it, expect } from 'vitest';
import { classifyMlCoastRegion, selectActiveSpeciesForPoint } from './speciesSelector';
import { SPECIES_ENCYCLOPEDIA } from '../../utils/speciesDatabase';
import type { FishingSpot } from '../../types';

const makeSpot = (lat: number, lng: number, targetSpecies: string[] = []): FishingSpot => ({
  id: 'sel-spot',
  user_id: 'u1',
  author_name: 'tester',
  is_public: true,
  name: '테스트 포인트',
  spot_type: 'BREAKWATER',
  lat,
  lng,
  directions: '',
  photo_urls: [],
  fishing_methods: ['LURE'],
  target_species: targetSpecies,
  created_at: '2026-12-31T00:00:00Z',
});

describe('selectActiveSpeciesForPoint (Top 4~6 species compression)', () => {
  it('honors user-selected target species mode and caps at max 6', () => {
    const selected = selectActiveSpeciesForPoint({
      spot: makeSpot(34.75, 128.45),
      sst: 19,
      targetDate: new Date(2026, 9, 15, 18, 0, 0),
      favoriteSpecies: ['감성돔', '볼락', '무늬오징어', '전갱이', '농어', '우럭', '광어'],
    });
    expect(selected.length).toBe(6);
    expect(selected).not.toContain('주꾸미');
  });

  it('compresses a 20+ species pool in South Sea down to 4~6 active in-season species', () => {
    const fullPool = Object.keys(SPECIES_ENCYCLOPEDIA);
    expect(fullPool.length).toBeGreaterThanOrEqual(20);

    const selected = selectActiveSpeciesForPoint({
      spot: makeSpot(34.75, 128.45),
      sst: 20,
      targetDate: new Date(2026, 9, 15, 19, 0, 0), // Oct evening
      candidateSpeciesPool: fullPool,
      depthM: 7,
    });
    expect(selected.length).toBeGreaterThanOrEqual(4);
    expect(selected.length).toBeLessThanOrEqual(6);
    // Strict off-season / low-prior species in South Sea Oct shouldn't crowd out active targets
    expect(selected.every((n) => Boolean(SPECIES_ENCYCLOPEDIA[n]))).toBe(true);
  });

  it('excludes strictly inactive nocturnal species at shallow noon when diurnal alternatives exist', () => {
    const pool = ['우럭', '볼락', '풀치(갈치)', '갈치', '광어', '감성돔', '숭어', '학꽁치', '방어', '삼치', '참돔', '농어'];
    const selected = selectActiveSpeciesForPoint({
      spot: makeSpot(35.0, 128.5),
      sst: 17,
      targetDate: new Date(2026, 4, 15, 12, 30, 0), // May noon
      candidateSpeciesPool: pool,
      depthM: 5,
    });
    expect(selected.length).toBeGreaterThanOrEqual(4);
    expect(selected.length).toBeLessThanOrEqual(6);
    // At shallow noon (5m), strictly nocturnal species should be dropped in favor of active daytime species
    expect(selected).not.toContain('풀치(갈치)');
  });

  it('shifts East Sea seasonal selection between winter and autumn', () => {
    const eastSpot = makeSpot(36.85, 129.42);
    const winter = selectActiveSpeciesForPoint({
      spot: eastSpot,
      sst: 10.5,
      targetDate: new Date(2026, 0, 15, 20, 0, 0), // Jan night
      depthM: 7,
    });
    const autumn = selectActiveSpeciesForPoint({
      spot: eastSpot,
      sst: 19.5,
      targetDate: new Date(2026, 9, 15, 19, 0, 0), // Oct night
      depthM: 7,
    });
    expect(winter.length).toBeGreaterThanOrEqual(4);
    expect(autumn.length).toBeGreaterThanOrEqual(4);
    expect(winter.join(',')).not.toBe(autumn.join(','));
  });

  it('never returns an empty array even under extreme cold shock', () => {
    const selected = selectActiveSpeciesForPoint({
      spot: makeSpot(36.85, 129.42),
      sst: 0.5,
      targetDate: new Date(2026, 0, 20, 3, 0, 0),
      depthM: 5,
    });
    expect(selected.length).toBeGreaterThanOrEqual(1);
    expect(selected.length).toBeLessThanOrEqual(6);
  });

  it('classifies KR vs JP water domains strictly and never leaks KR 우럭 into Japan', () => {
    expect(classifyMlCoastRegion(35.10, 129.04)).toEqual({ waterDomain: 'KR', region: 'SOUTH' });
    expect(classifyMlCoastRegion(35.65, 139.77)).toEqual({ waterDomain: 'JP', region: 'JP_CENTRAL' });
    expect(classifyMlCoastRegion(33.60, 130.40)).toEqual({ waterDomain: 'JP', region: 'JP_WEST' });
    expect(classifyMlCoastRegion(43.19, 141.00)).toEqual({ waterDomain: 'JP', region: 'JP_NORTH' });
    expect(classifyMlCoastRegion(26.21, 127.68)).toEqual({ waterDomain: 'JP', region: 'JP_OKINAWA' });

    const otaru = selectActiveSpeciesForPoint({
      spot: makeSpot(43.19, 141.00),
      sst: 11.0,
      targetDate: new Date(2026, 4, 15, 20, 0, 0),
      depthM: 6,
    });
    expect(otaru.length).toBeGreaterThanOrEqual(1);
    expect(otaru).not.toContain('우럭');
    expect(otaru.some((n) => n.includes('クロソイ') || n.includes('ホッケ') || n.includes('アイナメ') || n.includes('メバル'))).toBe(true);

    const naha = selectActiveSpeciesForPoint({
      spot: makeSpot(26.21, 127.68),
      sst: 25.5,
      targetDate: new Date(2026, 5, 15, 18, 30, 0),
      depthM: 5,
    });
    expect(naha.length).toBeGreaterThanOrEqual(1);
    expect(naha).not.toContain('우럭');
    expect(naha.some((n) => n.includes('タマン') || n.includes('ミーバイ') || n.includes('アオリイカ') || n.includes('カスミアジ'))).toBe(true);
  });
});
