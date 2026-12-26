import { describe, it, expect } from 'vitest';
import { JP_SPECIES_DATABASE } from '../../data/jpSpeciesDatabase';
import jpReferenceSpots from '../../data/jpReferenceSpots.json';
import {
  NEUTRAL_FALLBACK_SPECIES,
  resolveCanonicalSpeciesId,
  resolveJpEcoregion,
  resolveSpotSpeciesPool,
} from './speciesRegistry';

describe('Canonical speciesRegistry, JP 25-species pack & JP 25-reference-spots', () => {
  it('provides 25 JP species covering all 4 JP ecoregions', () => {
    expect(JP_SPECIES_DATABASE).toHaveLength(25);
    const regions = new Set(JP_SPECIES_DATABASE.flatMap((s) => s.ecoregions));
    expect(regions.has('JP_NORTH')).toBe(true);
    expect(regions.has('JP_CENTRAL')).toBe(true);
    expect(regions.has('JP_WEST')).toBe(true);
    expect(regions.has('JP_OKINAWA')).toBe(true);
  });

  it('provides 50+ curated JP reference spots with casting arcs and official source URLs across 4 ecoregions', () => {
    expect(jpReferenceSpots.length).toBeGreaterThanOrEqual(50);
    expect(new Set(jpReferenceSpots.map((s) => s.id)).size).toBe(jpReferenceSpots.length);
    const ecoregions = new Set(jpReferenceSpots.map((s) => s.ecoregion_id));
    expect(ecoregions.size).toBe(4);
    for (const spot of jpReferenceSpots) {
      expect(spot.is_reference).toBe(true);
      expect(spot.country_code).toBe('JP');
      expect(typeof spot.casting_start_deg).toBe('number');
      expect(typeof spot.casting_end_deg).toBe('number');
      expect(spot.official_source_url).toMatch(/^https:\/\//);
    }
  });

  it('normalizes KR/JP/EN aliases to canonical scientific IDs', () => {
    expect(resolveCanonicalSpeciesId('シーバス', JP_SPECIES_DATABASE)).toBe('lateolabrax_japonicus');
    expect(resolveCanonicalSpeciesId('농어', JP_SPECIES_DATABASE)).toBe('lateolabrax_japonicus');
    expect(resolveCanonicalSpeciesId('풀치(갈치)', JP_SPECIES_DATABASE)).toBe('trichiurus_lepturus');
    expect(resolveCanonicalSpeciesId('アオリイカ', JP_SPECIES_DATABASE)).toBe('sepioteuthis_lessoniana');
  });

  it('builds JP regional species pool with pinned priority and never falls back to KR 우럭', () => {
    expect(resolveJpEcoregion(43.18)).toBe('JP_NORTH');
    expect(resolveJpEcoregion(35.61)).toBe('JP_CENTRAL');
    expect(resolveJpEcoregion(33.65)).toBe('JP_WEST');
    expect(resolveJpEcoregion(26.21)).toBe('JP_OKINAWA');

    // Tokyo Bay with pinned Bigfin Reef Squid
    const tokyoPool = resolveSpotSpeciesPool(35.61, 139.77, ['アオリイカ'], JP_SPECIES_DATABASE, 'ja');
    expect(tokyoPool[0].canonicalId).toBe('sepioteuthis_lessoniana');
    expect(tokyoPool.some((s) => s.displayName === '우럭')).toBe(false);

    // Empty JP pack falls back to neutral coastal profile (not 우럭)
    const fallback = resolveSpotSpeciesPool(26.21, 127.67, [], [], 'en');
    expect(fallback).toEqual([NEUTRAL_FALLBACK_SPECIES]);
  });
});
