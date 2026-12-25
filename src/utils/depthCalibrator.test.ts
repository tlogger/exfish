import { describe, it, expect } from 'vitest';
import { resolveRigPhysicsParams, simulateSink3D } from './physicsEngine';
import {
  recordDepthCalibrationSample,
  resolveCalibratedDepthAtTide,
  solveDepthFromFallTime,
} from './depthCalibrator';

describe('Countdown Depth Calibrator (RK4 bisection, outlier guard & relative tide delta)', () => {
  const rig10g = resolveRigPhysicsParams(10, {
    type: 'LURE',
    jigheadWeightGrams: 10,
    weightGrams: 1.5,
    surfaceAreaCm2: 2.2,
    shape: 'STRAIGHT',
    lengthInches: 2.5,
  });

  it('round-trips simulateSink3D -> solveDepthFromFallTime within 0.3m including 15m deep breakwaters', () => {
    const sinkBase = { rig: rig10g, peSize: 0.8, currentSurfMps: 0.25, relativeCurrDirDeg: 90 };
    const forward = simulateSink3D({ ...sinkBase, depthM: 15.0 });
    expect(forward.reached).toBe(true);

    const solved = solveDepthFromFallTime(forward.bottomTime, sinkBase);
    expect(solved.ok).toBe(true);
    expect(Math.abs((solved.depthM ?? 0) - 15.0)).toBeLessThanOrEqual(0.3);
    expect(solved.iterations).toBeLessThanOrEqual(9);
  });

  it('rejects out-of-range fall times (<1.5s or >90s) and unreached drift conditions', () => {
    const sinkBase = { rig: rig10g, peSize: 0.8, currentSurfMps: 0.2 };
    expect(solveDepthFromFallTime(0.8, sinkBase)).toEqual({ ok: false, reason: 'out_of_range' });
    expect(solveDepthFromFallTime(95.0, sinkBase)).toEqual({ ok: false, reason: 'out_of_range' });

    // Ultra-light 0.5g jighead in 4.0 m/s torrential current stalls before reaching bottom
    const lightRig = resolveRigPhysicsParams(0.5, {
      type: 'LURE',
      jigheadWeightGrams: 0.5,
      weightGrams: 1.8,
      surfaceAreaCm2: 3.5,
      shape: 'SHAD',
      lengthInches: 3.0,
    });
    const unreached = solveDepthFromFallTime(60.0, { rig: lightRig, peSize: 2.0, currentSurfMps: 4.0 });
    expect(unreached.ok).toBe(false);
  });

  it('accepts deep breakwater samples without prior rejection, rejects ±40% outliers from sampleCount>=2, and applies relative tide delta', () => {
    // 1st sample: 16.0m at tide 1.2m (no hard rejection vs shallow prior!)
    const r1 = recordDepthCalibrationSample(undefined, 16.0, 1.2, '2026-11-10T06:00:00Z');
    expect(r1.ok).toBe(true);
    expect(r1.record?.depthM).toBe(16.0);

    // 2nd sample: 16.8m at tide 1.8m -> normalized to refTide(1.2m) = 16.2m
    const r2 = recordDepthCalibrationSample(r1.record, 16.8, 1.8, '2026-11-10T08:00:00Z');
    expect(r2.ok).toBe(true);
    expect(r2.record?.sampleCount).toBe(2);

    // 3rd sample: 4.0m extreme outlier (> ±40% off ~16.1m) -> rejected
    const r3 = recordDepthCalibrationSample(r2.record, 4.0, 1.2, '2026-11-10T09:00:00Z');
    expect(r3).toEqual({ ok: false, reason: 'outlier_rejected' });

    // Relative tide delta: D(t) = D_solved + (h(t) - h(t_0))
    const lowTideDepth = resolveCalibratedDepthAtTide(r2.record!, 0.2);
    expect(lowTideDepth).toBeCloseTo(r2.record!.depthM - 1.0, 1);
  });
});
