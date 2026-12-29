import { describe, it, expect } from 'vitest';
import {
  resolveRigPhysicsParams,
  simulateSink3D,
} from './physicsEngine';
import {
  calculateAerodynamicCastingDrift,
  calculateCalibratedDistance,
  calculateSinkingPhysics,
  getBaitSpecs,
} from './tackleCalibration';

describe('물리 엔진 논리적 무모순 및 계산 일치 TDD 검증', () => {
  const lure2in = getBaitSpecs('LURE', 2, 'GRUB');

  it('1. 미착저(reached=false) 급류 조건에서도 effSinkSpeedMps가 무조류 침강 속도를 초과하거나 폭증하지 않는다', () => {
    const res = calculateSinkingPhysics(1.0, 20.0, 2.5, lure2in, {
      castBearingDeg: 0,
      currentDirectionDeg: 90,
      peLineSize: 1.5,
    });
    expect(res.canReachBottom).toBe(false);
    // 과거 버그: effectiveSinkDepth / fallTimeSec 로 4~10 m/s 폭증하던 현상 원천 차단
    expect(res.effSinkSpeedMps).toBeLessThanOrEqual(res.sinkSpeedMps + 0.02);
    expect(res.effSinkSpeedMps).toBeLessThan(1.0);
  });

  it('2. simulateSink3D의 uCrit(임계 유속)가 RK4 적분의 reached 판정 및 방향성(횡조류 < 맞조류)과 일치한다', () => {
    const rig = resolveRigPhysicsParams(3.5, lure2in);

    // 횡조류(90°) vs 맞조류(180°): 횡조류에서 라인 보잉이 크므로 임계 유속이 더 낮아야 함
    const probeCross = simulateSink3D({
      rig,
      peSize: 0.8,
      depthM: 12,
      currentSurfMps: 0.5,
      relativeCurrDirDeg: 90,
    });
    const probeHead = simulateSink3D({
      rig,
      peSize: 0.8,
      depthM: 12,
      currentSurfMps: 0.5,
      relativeCurrDirDeg: 180,
    });
    expect(probeCross.uCrit).toBeLessThan(probeHead.uCrit);

    // uCrit 미만(0.65x)에서는 확실히 착저 성공, uCrit 크게 초과(1.8x)에서는 착저 실패
    const belowCrit = simulateSink3D({
      rig,
      peSize: 0.8,
      depthM: 12,
      currentSurfMps: probeCross.uCrit * 0.65,
      relativeCurrDirDeg: 90,
    });
    const aboveCrit = simulateSink3D({
      rig,
      peSize: 0.8,
      depthM: 12,
      currentSurfMps: probeCross.uCrit * 1.8,
      relativeCurrDirDeg: 90,
    });
    expect(belowCrit.reached).toBe(true);
    expect(aboveCrit.reached).toBe(false);
  });

  it('3. headwindMps 부호가 맞바람(+)/순풍(-)/횡풍(0)으로 일관되며 순풍 > 무풍 > 맞바람 비거리 단조성을 만족한다', () => {
    const base = calculateCalibratedDistance(7, 0.8, 'ML', 2.59, lure2in).distanceMeters;
    // 캐스팅 방위 0°(북):
    // windDirectionDeg = 0°(북풍, 북→남) => 정면 맞바람
    // windDirectionDeg = 180°(남풍, 남→북) => 정면 순풍
    // windDirectionDeg = 270°(서풍, 서→동) => 우측 횡풍
    const head = calculateAerodynamicCastingDrift(0, base, 8, 0, 7, 0.8, 2, lure2in, 'ML', 2.59);
    const tail = calculateAerodynamicCastingDrift(0, base, 8, 180, 7, 0.8, 2, lure2in, 'ML', 2.59);
    const cross = calculateAerodynamicCastingDrift(0, base, 8, 270, 7, 0.8, 2, lure2in, 'ML', 2.59);

    expect(head.headwindMps).toBeGreaterThan(7.5);
    expect(tail.headwindMps).toBeLessThan(-7.5);
    expect(Math.abs(cross.headwindMps)).toBeLessThanOrEqual(0.1);
    expect(cross.crosswindMps).toBeGreaterThan(7.5);

    expect(tail.targetDistanceM).toBeGreaterThan(base);
    expect(head.targetDistanceM).toBeLessThan(base);
    expect(tail.actualDistanceM).toBeGreaterThan(base);
    expect(cross.actualDistanceM).toBeLessThanOrEqual(base);
  });

  it('4. 횡풍 편류는 실제 로드 제원(rodPower/rodLengthM)을 반영하며 상한(0.45*base) 내에서 단조 스케일링된다', () => {
    const d30 = calculateAerodynamicCastingDrift(0, 30, 6, 270, 14, 1.0, 2, lure2in, 'M', 2.6);
    const d60 = calculateAerodynamicCastingDrift(0, 60, 6, 270, 14, 1.0, 2, lure2in, 'M', 2.6);
    expect(d30.driftDistanceM).toBeGreaterThan(0);
    expect(d60.driftDistanceM).toBeGreaterThan(d30.driftDistanceM);
    expect(d60.driftDistanceM).toBeLessThanOrEqual(60 * 0.45);

    // 4.2m SURF 원투대 전달 시 기본 2.6m 로드 가정보다 scaleToBase 왜곡이 줄어 합리적 편류/비거리 산출
    const liveBait = getBaitSpecs('LIVE', 2, 'GRUB');
    const baseSurf = calculateCalibratedDistance(60, 2.0, 'SURF', 4.2, liveBait).distanceMeters;
    const surfCast = calculateAerodynamicCastingDrift(0, baseSurf, 7, 270, 60, 2.0, 2, liveBait, 'SURF', 4.2);
    const defaultRodCast = calculateAerodynamicCastingDrift(0, baseSurf, 7, 270, 60, 2.0, 2, liveBait);
    expect(surfCast.actualDistanceM).toBeGreaterThan(50);
    expect(surfCast.driftDistanceM).toBeGreaterThan(0);
    expect(surfCast.driftDistanceM).not.toBe(defaultRodCast.driftDistanceM);
  });

  it('5. 에기(ClCd > 0)는 무조류에서도 활공 양력이 활성화되어 ClCd=0 대비 감속 침강하며 현실 침강 속도(0.22~0.48 m/s)를 보인다', () => {
    const egiBait = getBaitSpecs('LURE', 2, 'GRUB', 20, 0, 1, 20, 'JUKKUMI');
    const egiRig = resolveRigPhysicsParams(20, egiBait);
    expect(egiRig.ClCd).toBeGreaterThan(0.5);

    const simEgi = simulateSink3D({
      rig: egiRig,
      peSize: 0.8,
      depthM: 8,
      currentSurfMps: 0,
      relativeCurrDirDeg: 90,
    });
    const simNoLift = simulateSink3D({
      rig: { ...egiRig, ClCd: 0 },
      peSize: 0.8,
      depthM: 8,
      currentSurfMps: 0,
      relativeCurrDirDeg: 90,
    });

    expect(simEgi.reached).toBe(true);
    // 무조류에서도 에기 활공 양력으로 인해 ClCd=0보다 느리게 침강하고 수평 활공 거리(>0)가 생성됨
    expect(simEgi.vAvg).toBeLessThan(simNoLift.vAvg);
    expect(simEgi.driftDist).toBeGreaterThan(0.5);
    // 실전 3.5호(20g) 에기 침강 속도 범위 (약 2.1~4.5초/m)
    expect(simEgi.vAvg).toBeGreaterThanOrEqual(0.22);
    expect(simEgi.vAvg).toBeLessThanOrEqual(0.48);
  });
});
