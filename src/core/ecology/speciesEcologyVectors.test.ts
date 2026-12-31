import { describe, it, expect } from 'vitest';
import { SPECIES_ENCYCLOPEDIA } from '../../utils/speciesDatabase';
import {
  SPECIES_ECOLOGY_VECTORS,
  getRegionMonthPresence,
  getSpeciesEcologyVector,
} from './speciesEcologyVectors';

describe('speciesEcologyVectors (SSOT synced from ml/data/species_literature_kr.yaml)', () => {
  it('covers 100% of all 38 keys in SPECIES_ENCYCLOPEDIA', () => {
    const expectedKeys = Object.keys(SPECIES_ENCYCLOPEDIA);
    expect(expectedKeys.length).toBeGreaterThanOrEqual(38);
    for (const key of expectedKeys) {
      expect(SPECIES_ECOLOGY_VECTORS[key]).toBeDefined();
    }
  });

  it('enforces strict numeric bounds and 12-length regionMonthPrior arrays for all species', () => {
    const regions = ['WEST', 'SOUTH', 'EAST', 'JEJU'] as const;
    for (const [name, vec] of Object.entries(SPECIES_ECOLOGY_VECTORS)) {
      expect(vec.name).toBe(name);
      for (const r of regions) {
        const arr = vec.regionMonthPrior[r];
        expect(arr).toHaveLength(12);
        for (const p of arr) {
          expect(p).toBeGreaterThanOrEqual(0);
          expect(p).toBeLessThanOrEqual(1);
        }
      }
      expect(vec.harborTolerance).toBeGreaterThanOrEqual(0);
      expect(vec.harborTolerance).toBeLessThanOrEqual(1);
      expect(vec.exchangeSensitivity).toBeGreaterThanOrEqual(-1);
      expect(vec.exchangeSensitivity).toBeLessThanOrEqual(1);
      expect(vec.turbidityPref).toBeGreaterThanOrEqual(-1);
      expect(vec.turbidityPref).toBeLessThanOrEqual(1);
      expect(vec.salinitySensitivity).toBeGreaterThanOrEqual(0);
      expect(vec.salinitySensitivity).toBeLessThanOrEqual(1);
      expect(vec.pressureDeltaPref).toBeGreaterThanOrEqual(-1);
      expect(vec.pressureDeltaPref).toBeLessThanOrEqual(1);
      expect(vec.thermalShockSensitivity).toBeGreaterThanOrEqual(0);
      expect(vec.thermalShockSensitivity).toBeLessThanOrEqual(1);
      for (const m of ['LURE', 'SURF', 'FLOAT'] as const) {
        expect(vec.lureBaitAffinity[m]).toBeGreaterThanOrEqual(0);
        expect(vec.lureBaitAffinity[m]).toBeLessThanOrEqual(1);
      }
    }
  });

  it('encodes literature-consistent ecological priors for iconic KR species', () => {
    // 서해 주꾸미: 10월 최성기 > 0.85, 1월 비시즌 < 0.15
    expect(getRegionMonthPresence('주꾸미', 'WEST', 10)).toBeGreaterThan(0.85);
    expect(getRegionMonthPresence('주꾸미', 'WEST', 1)).toBeLessThan(0.15);

    // 기수 적응성: 농어(저염분 민감도 낮음) < 무늬오징어(민감도 높음)
    const seabass = getSpeciesEcologyVector('농어')!;
    const bigfin = getSpeciesEcologyVector('무늬오징어')!;
    expect(seabass.salinitySensitivity).toBeLessThan(bigfin.salinitySensitivity);

    // 내항 적응성: 우럭 > 방어
    const rockfish = getSpeciesEcologyVector('우럭')!;
    const yellowtail = getSpeciesEcologyVector('방어')!;
    expect(rockfish.harborTolerance).toBeGreaterThan(yellowtail.harborTolerance);
  });
});
