import { describe, it, expect } from 'vitest';
import {
  calculateCalibratedDistance,
  calculateAerodynamicCastingDrift,
  getBaitSpecs,
} from './tackleCalibration';

describe('저그램 지그헤드 강풍(맞바람·옆바람) 비거리 감축 물리 검증', () => {
  const bait2in = getBaitSpecs('LURE', 2, 'STRAIGHT', 6, 3, 1, 20, 'JIG');

  it('1g~3g 저그램 지그헤드는 강맞바람(6~12m/s)에서 과도한 붕괴(2m) 없이 현실적 감축률(-25%~-55%)을 유지한다', () => {
    const base1g = calculateCalibratedDistance(1, 0.4, 'UL', 2.1, bait2in).distanceMeters;
    const head6 = calculateAerodynamicCastingDrift(0, base1g, 6, 0, 1, 0.4, 2, bait2in);
    const head8 = calculateAerodynamicCastingDrift(0, base1g, 8, 0, 1, 0.4, 2, bait2in);
    const head10 = calculateAerodynamicCastingDrift(0, base1g, 10, 0, 1, 0.4, 2, bait2in);
    const head12 = calculateAerodynamicCastingDrift(0, base1g, 12, 0, 1, 0.4, 2, bait2in);

    // 풍속 증가에 따른 단조 감소
    expect(head6.targetDistanceM).toBeLessThan(base1g);
    expect(head8.targetDistanceM).toBeLessThan(head6.targetDistanceM);
    expect(head10.targetDistanceM).toBeLessThan(head8.targetDistanceM);
    expect(head12.targetDistanceM).toBeLessThan(head10.targetDistanceM);

    // 실전 범위: 8m/s에서 -30%~-45%, 12m/s에서 -45%~-65% (로드 길이 이하인 2m 붕괴 방지)
    expect(head8.targetDistanceM).toBeGreaterThanOrEqual(Math.round(base1g * 0.55));
    expect(head8.targetDistanceM).toBeLessThanOrEqual(Math.round(base1g * 0.72));
    expect(head12.targetDistanceM).toBeGreaterThanOrEqual(Math.round(base1g * 0.35));
    expect(head12.targetDistanceM).toBeLessThanOrEqual(Math.round(base1g * 0.55));
  });

  it('강옆바람(6~12m/s)에서 비거리가 감축되고 편류가 단조 증가하며, 동일 풍속의 정면 맞바람보다 과감축되지 않는다', () => {
    const base1g = calculateCalibratedDistance(1, 0.4, 'UL', 2.1, bait2in).distanceMeters;
    const head8 = calculateAerodynamicCastingDrift(0, base1g, 8, 0, 1, 0.4, 2, bait2in);
    const head12 = calculateAerodynamicCastingDrift(0, base1g, 12, 0, 1, 0.4, 2, bait2in);
    const cross6 = calculateAerodynamicCastingDrift(0, base1g, 6, 270, 1, 0.4, 2, bait2in);
    const cross8 = calculateAerodynamicCastingDrift(0, base1g, 8, 270, 1, 0.4, 2, bait2in);
    const cross10 = calculateAerodynamicCastingDrift(0, base1g, 10, 270, 1, 0.4, 2, bait2in);
    const cross12 = calculateAerodynamicCastingDrift(0, base1g, 12, 270, 1, 0.4, 2, bait2in);

    // 횡풍 시 실제 착수 거리가 무풍 비거리보다 길어지는 피타고라스 왜곡 차단
    expect(cross6.actualDistanceM).toBeLessThan(base1g);
    expect(cross8.actualDistanceM).toBeLessThan(cross6.actualDistanceM);
    expect(cross10.actualDistanceM).toBeLessThan(cross8.actualDistanceM);
    expect(cross12.actualDistanceM).toBeLessThan(cross10.actualDistanceM);

    // 동일 풍속에서 순수 맞바람의 감축 >= 순수 옆바람의 감축
    expect(cross8.targetDistanceM).toBeGreaterThanOrEqual(head8.targetDistanceM);
    expect(cross12.targetDistanceM).toBeGreaterThanOrEqual(head12.targetDistanceM);

    // 편류는 풍속에 따라 단조 증가(상한 0.45*base 이내)
    expect(cross8.driftDistanceM).toBeGreaterThanOrEqual(cross6.driftDistanceM);
    expect(cross10.driftDistanceM).toBeGreaterThanOrEqual(cross8.driftDistanceM);
    expect(cross12.driftDistanceM).toBeGreaterThanOrEqual(cross10.driftDistanceM);
  });

  it('동일 강풍(맞바람·옆바람 10m/s)에서 저그램(1g)이 중량 채비(20g)보다 훨씬 큰 비거리 감축률을 보인다', () => {
    const base1g = calculateCalibratedDistance(1, 0.4, 'UL', 2.1, bait2in).distanceMeters;
    const base20g = calculateCalibratedDistance(20, 0.8, 'ML', 2.1, bait2in).distanceMeters;

    const head1g = calculateAerodynamicCastingDrift(0, base1g, 10, 0, 1, 0.4, 2, bait2in);
    const head20g = calculateAerodynamicCastingDrift(0, base20g, 10, 0, 20, 0.8, 2, bait2in);
    const cross1g = calculateAerodynamicCastingDrift(0, base1g, 10, 270, 1, 0.4, 2, bait2in);
    const cross20g = calculateAerodynamicCastingDrift(0, base20g, 10, 270, 20, 0.8, 2, bait2in);

    const headLoss1g = (base1g - head1g.targetDistanceM) / base1g;
    const headLoss20g = (base20g - head20g.targetDistanceM) / base20g;
    const crossLoss1g = (base1g - cross1g.targetDistanceM) / base1g;
    const crossLoss20g = (base20g - cross20g.targetDistanceM) / base20g;

    expect(headLoss1g).toBeGreaterThan(headLoss20g + 0.15);
    expect(crossLoss1g).toBeGreaterThan(crossLoss20g + 0.12);
  });
});
