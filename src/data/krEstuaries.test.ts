import { describe, it, expect } from 'vitest';
import krEstuaries from './krEstuaries.json';

describe('krEstuaries.json (KR official coastal river mouths master)', () => {
  it('contains >= 55 unique coastal river mouths within Korea bbox with valid basin area and discharge', () => {
    expect(Array.isArray(krEstuaries)).toBe(true);
    expect(krEstuaries.length).toBeGreaterThanOrEqual(55);

    const ids = new Set<string>();
    const regions = new Set<string>();
    for (const e of krEstuaries) {
      expect(e.id).toBeTruthy();
      expect(ids.has(e.id)).toBe(false);
      ids.add(e.id);

      expect(e.name).toBeTruthy();
      expect(e.lat).toBeGreaterThanOrEqual(33.0);
      expect(e.lat).toBeLessThanOrEqual(38.7);
      expect(e.lng).toBeGreaterThanOrEqual(125.0);
      expect(e.lng).toBeLessThanOrEqual(130.0);
      expect(e.basinAreaKm2).toBeGreaterThanOrEqual(30);
      expect(e.baselineDischargeM3s).toBeGreaterThan(0);
      expect(typeof e.hasEstuaryDam).toBe('boolean');
      expect(['WEST', 'SOUTH', 'EAST']).toContain(e.region);
      regions.add(e.region);
    }

    expect(regions.has('WEST')).toBe(true);
    expect(regions.has('SOUTH')).toBe(true);
    expect(regions.has('EAST')).toBe(true);
  });

  it('includes all major Korean coastal rivers', () => {
    const names = krEstuaries.map((e) => e.name);
    for (const required of ['낙동강', '금강', '영산강', '섬진강', '한강', '태화강', '형산강']) {
      expect(names.some((n) => n.includes(required))).toBe(true);
    }
  });
});
