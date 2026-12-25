import { describe, expect, it } from 'vitest';
import {
  currentDirectionFromSi,
  currentDirectionToSi,
  currentVelocityFromSi,
  currentVelocityToSi,
  formatCurrentDirectionSi,
  formatDepthSi,
  formatTempSi,
  formatWeightSi,
  formatWindDirectionSi,
  lengthFromSi,
  lengthToSi,
  tempFromSi,
  tempToSi,
  weightFromSi,
  weightToSi,
  windDirectionFromSi,
  windDirectionToSi,
  windSpeedFromSi,
  windSpeedToSi,
} from './siBoundary';
import { resolveRigPhysicsParams, resolveRodPhysicsSpec, simulateCast3D, simulateSink3D } from '../../utils/physicsEngine';

describe('siBoundary: SI 단위계 양방향 변환 및 방향 관행', () => {
  it('모든 스칼라 단위(풍속·유속·무게·길이·온도)의 입력->SI->출력 왕복 변환이 정확하다', () => {
    // Wind speed
    expect(windSpeedFromSi(windSpeedToSi(15, 'mph'), 'mph')).toBeCloseTo(15, 6);
    expect(windSpeedFromSi(windSpeedToSi(12, 'knot'), 'knot')).toBeCloseTo(12, 6);
    expect(windSpeedFromSi(windSpeedToSi(36, 'kmh'), 'kmh')).toBeCloseTo(36, 6);
    expect(windSpeedToSi(36, 'kmh')).toBeCloseTo(10, 6);

    // Current velocity
    expect(currentVelocityFromSi(currentVelocityToSi(2.0, 'knot'), 'knot')).toBeCloseTo(2.0, 6);
    expect(currentVelocityToSi(50, 'cms')).toBeCloseTo(0.5, 6);

    // Weight (g / oz / gou)
    expect(weightFromSi(weightToSi(0.5, 'oz'), 'oz')).toBeCloseTo(0.5, 6);
    expect(weightToSi(1, 'oz')).toBeCloseTo(28.349523, 4);
    expect(weightToSi(4, 'gou')).toBeCloseTo(15, 6);
    expect(formatWeightSi(15, 'gou', 'ja')).toBe('4号');
    expect(formatWeightSi(15, 'gou', 'ko')).toBe('4호');
    expect(formatWeightSi(28.3495, 'oz', 'en')).toBe('1.00 oz');

    // Depth / Length (m / ft)
    expect(lengthFromSi(lengthToSi(32.8084, 'ft'), 'ft')).toBeCloseTo(32.8084, 4);
    expect(lengthToSi(10, 'ft')).toBeCloseTo(3.048, 6);
    expect(formatDepthSi(10, 'ft')).toBe('32.8 ft');
    expect(formatDepthSi(10, 'm')).toBe('10.0 m');

    // Temperature (C / F)
    expect(tempToSi(68, 'F')).toBeCloseTo(20, 6);
    expect(tempFromSi(20, 'F')).toBeCloseTo(68, 6);
    expect(formatTempSi(20, 'F')).toBe('68.0°F');
    expect(formatTempSi(20, 'C')).toBe('20.0°C');
  });

  it('풍향 관행(한국 FROM vs 미국 TO)이 정확히 180도 변환·역변환된다', () => {
    // 내부 SI: 0° = 북쪽에서 불어오는 바람 (남쪽으로 이동)
    expect(windDirectionFromSi(0, 'from')).toBe(0);
    expect(windDirectionFromSi(0, 'to')).toBe(180);

    expect(formatWindDirectionSi(0, 'ko', 'from')).toBe('북풍');
    expect(formatWindDirectionSi(0, 'ja', 'from')).toBe('北風');
    // TO 관행: 남쪽으로 가는 바람 -> 남풍 / S wind
    expect(formatWindDirectionSi(0, 'en', 'to')).toBe('S wind');
    expect(formatWindDirectionSi(0, 'ko', 'to')).toBe('남풍');

    // 역변환: 미국(TO) 사용자가 남향(180°)을 입력하면 내부 SI(FROM)는 0°로 정규화
    expect(windDirectionToSi(180, 'to')).toBe(0);
    expect(windDirectionToSi(0, 'from')).toBe(0);
  });

  it('조류 방향 관행(해양학 TO vs FROM)이 정확히 180도 변환·역변환된다', () => {
    // 내부 SI: 90° = 동쪽으로 흘러가는 조류
    expect(currentDirectionFromSi(90, 'to')).toBe(90);
    expect(currentDirectionFromSi(90, 'from')).toBe(270);
    expect(formatCurrentDirectionSi(90, 'ko', 'to')).toBe('동류');
    expect(formatCurrentDirectionSi(90, 'en', 'to')).toBe('E flow');
    expect(formatCurrentDirectionSi(90, 'en', 'from')).toBe('W flow');
    expect(currentDirectionToSi(270, 'from')).toBe(90);
  });

  it('국가/단위계/방향 관행이 달라도 SI 경계를 거친 물리 엔진 계산 결과는 비트 단위로 불변이다', () => {
    const rod = resolveRodPhysicsSpec('ML', 2.6);

    // 시나리오 A: 한국 표준 단위 입력 (10g, 맞바람 5m/s 북풍 FROM 0°, 수심 8m, 유속 0.5m/s 동류 TO 90°)
    const weightGKr = weightToSi(10, 'g');
    const windSpeedKr = windSpeedToSi(5, 'ms');
    const windFromKr = windDirectionToSi(0, 'from');
    const depthKr = lengthToSi(8, 'm');
    const currVelKr = currentVelocityToSi(0.5, 'ms');
    const currToKr = currentDirectionToSi(90, 'to');

    // 시나리오 B: 미국/야드파운드+반대 방향 관행 입력 (동일 물리 상태)
    const weightGUs = weightToSi(weightFromSi(10, 'oz'), 'oz');
    const windSpeedUs = windSpeedToSi(windSpeedFromSi(5, 'mph'), 'mph');
    const windFromUs = windDirectionToSi(windDirectionFromSi(0, 'to'), 'to');
    const depthUs = lengthToSi(lengthFromSi(8, 'ft'), 'ft');
    const currVelUs = currentVelocityToSi(currentVelocityFromSi(0.5, 'knot'), 'knot');
    const currToUs = currentDirectionToSi(currentDirectionFromSi(90, 'from'), 'from');

    const rigKr = resolveRigPhysicsParams(weightGKr, {
      type: 'LURE',
      jigheadWeightGrams: weightGKr,
      lengthInches: 2,
      shape: 'STRAIGHT',
      weightGrams: 1.5,
      surfaceAreaCm2: 4,
    });
    const rigUs = resolveRigPhysicsParams(weightGUs, {
      type: 'LURE',
      jigheadWeightGrams: weightGUs,
      lengthInches: 2,
      shape: 'STRAIGHT',
      weightGrams: 1.5,
      surfaceAreaCm2: 4,
    });

    const castKr = simulateCast3D({
      rod,
      rig: rigKr,
      peSize: 0.8,
      windSpeed10m: windSpeedKr,
      relativeWindDirDeg: (windFromKr + 180) % 360,
      tempC: tempToSi(18, 'C'),
    });
    const castUs = simulateCast3D({
      rod,
      rig: rigUs,
      peSize: 0.8,
      windSpeed10m: windSpeedUs,
      relativeWindDirDeg: (windFromUs + 180) % 360,
      tempC: tempToSi(tempFromSi(18, 'F'), 'F'),
    });

    expect(castUs.distX).toBeCloseTo(castKr.distX, 6);
    expect(castUs.flightTime).toBeCloseTo(castKr.flightTime, 6);

    const sinkKr = simulateSink3D({
      rig: rigKr,
      peSize: 0.8,
      depthM: depthKr,
      currentSurfMps: currVelKr,
      relativeCurrDirDeg: currToKr,
      waterTempC: tempToSi(15, 'C'),
    });
    const sinkUs = simulateSink3D({
      rig: rigUs,
      peSize: 0.8,
      depthM: depthUs,
      currentSurfMps: currVelUs,
      relativeCurrDirDeg: currToUs,
      waterTempC: tempToSi(tempFromSi(15, 'F'), 'F'),
    });

    expect(sinkUs.bottomTime).toBeCloseTo(sinkKr.bottomTime, 6);
    expect(sinkUs.driftDist).toBeCloseTo(sinkKr.driftDist, 6);
  });
});
