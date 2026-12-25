import { describe, it, expect } from 'vitest';
import {
  getLineSpec,
  REEL_SPOOL_DIA_MM,
  resolveRigPhysicsParams,
  resolveRodPhysicsSpec,
  simulateCast3D,
  simulateSink3D,
} from './physicsEngine';

describe('physicsEngine line materials (PE/MONO/FLUORO) & spoolDiaMm', () => {
  const rod = resolveRodPhysicsSpec('ML', 2.6);
  const rig = resolveRigPhysicsParams(10, {
    type: 'LURE',
    jigheadWeightGrams: 10,
    weightGrams: 1.5,
    surfaceAreaCm2: 2.2,
    shape: 'STRAIGHT',
    lengthInches: 2.5,
  });

  it('returns distinct densities for PE (970), MONO (1140), and FLUORO (1780)', () => {
    expect(getLineSpec('PE', 1.0).rho).toBe(970);
    expect(getLineSpec('MONO', 2.0).rho).toBe(1140);
    expect(getLineSpec('FLUORO', 2.0).rho).toBe(1780);
    expect(REEL_SPOOL_DIA_MM['2500']).toBe(46);
  });

  it('keeps cast output bit-identical when spoolDiaMm is omitted vs default 46mm, and increases distance on larger spool', () => {
    const base = simulateCast3D({ rig, rod, peSize: 0.8 });
    const explicitDefault = simulateCast3D({ rig, rod, peSize: 0.8, spoolDiaMm: 46 });
    const largeSpool = simulateCast3D({ rig, rod, peSize: 0.8, spoolDiaMm: REEL_SPOOL_DIA_MM['6000'] });

    expect(base.distX).toBe(explicitDefault.distX);
    expect(largeSpool.distX).toBeGreaterThanOrEqual(base.distX);
  });

  it('sinks slightly faster with dense FLUORO than buoyant PE of identical size in calm water', () => {
    const peSink = simulateSink3D({ rig, peSize: 1.0, lineType: 'PE', depthM: 12, currentSurfMps: 0.1 });
    const flSink = simulateSink3D({ rig, peSize: 1.0, lineType: 'FLUORO', depthM: 12, currentSurfMps: 0.1 });

    expect(peSink.reached).toBe(true);
    expect(flSink.reached).toBe(true);
    expect(flSink.bottomTime).toBeLessThan(peSink.bottomTime);
  });
});
