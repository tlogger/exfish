import { describe, it, expect } from 'vitest';
import type { WaterFeatureLike } from '../core/geometry/waterRaycaster';
import {
  createCoastalHeatmapEngine,
  runCoastalDynamicPass,
  runCoastalStaticPass,
} from './coastalHeatmapCore';

function boxPoly(minLng: number, minLat: number, maxLng: number, maxLat: number, cls = 'ocean'): WaterFeatureLike {
  return {
    properties: { class: cls },
    geometry: {
      type: 'Polygon',
      coordinates: [[
        [minLng, minLat],
        [maxLng, minLat],
        [maxLng, maxLat],
        [minLng, maxLat],
        [minLng, minLat],
      ]],
    },
  };
}

describe('coastalHeatmapCore (2-Pass static viewport + fast dynamic timestep)', () => {
  const baseLat = 35.1;
  const baseLng = 129.0;

  it('caches static ribbon cells once and recomputes dynamic metrics across +0h/+6h/+12h under 20ms', () => {
    const ocean = boxPoly(baseLng - 0.02, baseLat - 0.02, baseLng + 0.02, baseLat);
    const bounds = {
      swLat: baseLat - 0.005,
      swLng: baseLng - 0.004,
      neLat: baseLat + 0.002,
      neLng: baseLng + 0.004,
    };
    const estuaries = [
      {
        id: 'kr_nakdong',
        name: '낙동강',
        lat: baseLat,
        lng: baseLng - 0.006,
        basinAreaKm2: 23384,
        baselineDischargeM3s: 465,
        hasEstuaryDam: true,
        source: 'kr_master' as const,
      },
    ];

    const staticRes = runCoastalStaticPass({
      waterFeatures: [ocean],
      bounds,
      maxReachM: 200,
      alongSpacingM: 120,
      offshoreSteps: 3,
      estuaries,
    });
    expect(staticRes.staticCells.length).toBeGreaterThan(0);
    expect(staticRes.mergedEstuaries.length).toBeGreaterThanOrEqual(1);

    const t0 = performance.now();
    const d0 = runCoastalDynamicPass(staticRes, {
      offsetHours: 0,
      currentVelMs: 0.4,
      currentDirDeg: 90, // Eastward -> downstream from estuary
      precip72hMm: 18,
      dischargeByEstuaryId: { kr_nakdong: { dischargeM3s: 1400, baselineMedianM3s: 465, anomalyRatio: 3.01 } },
    });
    const d6 = runCoastalDynamicPass(staticRes, {
      offsetHours: 6,
      currentVelMs: 0.7,
      currentDirDeg: 270, // Westward -> upstream from estuary
      precip72hMm: 18,
      dischargeByEstuaryId: { kr_nakdong: { dischargeM3s: 1400, baselineMedianM3s: 465, anomalyRatio: 3.01 } },
    });
    const d12 = runCoastalDynamicPass(staticRes, {
      offsetHours: 12,
      currentVelMs: 0.2,
      currentDirDeg: 0, // Orthogonal to east-west coast -> lower alignment
      precip72hMm: 5,
      dischargeByEstuaryId: { kr_nakdong: { dischargeM3s: 500, baselineMedianM3s: 465, anomalyRatio: 1.08 } },
    });
    const elapsed = performance.now() - t0;

    expect(elapsed).toBeLessThan(20);
    expect(d0.cells.length).toBe(staticRes.staticCells.length);
    expect(d0.cells[0].freshwaterPlumeIdx).toBeGreaterThan(d6.cells[0].freshwaterPlumeIdx);
    expect(d12.cells[0].effectiveLocalCurrentMs).toBeLessThan(d6.cells[0].effectiveLocalCurrentMs);
    expect(d12.cells[0].flowCoastAlignment).toBeLessThan(d0.cells[0].flowCoastAlignment);

    // Stateful engine check (worker message handler core)
    const engine = createCoastalHeatmapEngine();
    const initResp = engine.handleMessage({
      type: 'INIT_VIEWPORT',
      requestId: 'r1',
      payload: {
        waterFeatures: [ocean],
        bounds,
        maxReachM: 200,
        alongSpacingM: 120,
        offshoreSteps: 3,
        estuaries,
      },
    });
    expect(initResp.type).toBe('VIEWPORT_READY');

    const evalResp = engine.handleMessage({
      type: 'EVAL_TIMESTEP',
      requestId: 'r2',
      payload: {
        offsetHours: 3,
        currentVelMs: 0.5,
        currentDirDeg: 90,
        precip72hMm: 10,
      },
    });
    expect(evalResp.type).toBe('TIMESTEP_RESULT');
    if (evalResp.type === 'TIMESTEP_RESULT') {
      expect(evalResp.cells.length).toBe(staticRes.staticCells.length);
      expect(evalResp.offsetHours).toBe(3);
    }
  });
});
