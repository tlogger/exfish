/**
 * 2-Pass 해안선 밀착 히트맵 연산 코어 (Web Worker 및 동기 폴백 공용)
 * - Pass 1 (INIT_VIEWPORT): 해안선 리본 추출 + 정적 물길/개방도 + 하구 병합 + 비노출 지형 결합 + 금지구역 마스킹
 * - Pass 2 (EVAL_TIMESTEP): 캐싱된 정적 셀에 시간대별 조류/강수/유량만 결합 (< 15ms)
 */
import type { ProhibitedZoneFeature } from '../types/prohibitedZone';
import {
  buildNearshoreCoastalRibbon,
  computeDynamicHydroFeatures,
  computeNeighborhoodEddySeams,
  detectOsmRiverMouths,
  evaluateFreshwaterPlume,
  type CoastalBounds,
  type DynamicHydroCell,
  type EstuaryDischargeMap,
  type EstuaryMouth,
  type FreshwaterPlumeResult,
  type StaticRibbonCell,
} from '../core/geometry/coastlineHydroEngine';
import type { WaterFeatureLike } from '../core/geometry/waterRaycaster';
import {
  registerTerrainChunk,
  resolveTerrainFeatures,
  type ResolvedTerrainFeatures,
  type SubstrateProbs,
  type TerrainChunk,
} from '../core/geometry/terrainFeatureStore';

export interface CoastalStaticInitPayload {
  waterFeatures: WaterFeatureLike[];
  bounds: CoastalBounds;
  maxReachM?: number;
  alongSpacingM?: number;
  offshoreSteps?: number;
  maxCells?: number;
  prohibitedZones?: ProhibitedZoneFeature[];
  excludeProhibited?: boolean;
  estuaries?: EstuaryMouth[];
  fallbackDepthM?: number;
  terrainChunks?: Array<{ key: string; chunk: TerrainChunk }>;
}

export interface CoastalStaticCellWithTerrain extends StaticRibbonCell {
  terrain: ResolvedTerrainFeatures;
}

export interface CoastalStaticCache {
  staticCells: CoastalStaticCellWithTerrain[];
  mergedEstuaries: EstuaryMouth[];
  maxReachM: number;
  computedAtMs: number;
}

export interface CoastalTimestepPayload {
  offsetHours: number;
  currentVelMs: number;
  currentDirDeg: number;
  precip72hMm?: number;
  dischargeByEstuaryId?: EstuaryDischargeMap;
  windSpeedMs?: number;
  windDirFromDeg?: number;
  waveHeightM?: number;
  waveDirFromDeg?: number;
  wavePeriodS?: number;
}

export interface CoastalEvaluatedCell extends DynamicHydroCell, FreshwaterPlumeResult {
  lat: number;
  lng: number;
  distFromShoreM: number;
  harborConstrictionIdx: number;
  depthM: number;
  seaNormalDeg?: number;
  alongSpacingUsedM?: number;
  cornerConvexity?: number;
  slopeDeg?: number;
  reefCue?: number;
  substrate?: SubstrateProbs;
}

export interface CoastalTimestepResult {
  offsetHours: number;
  cells: CoastalEvaluatedCell[];
  elapsedMs: number;
}

export type CoastalHeatmapWorkerRequest =
  | { type: 'INIT_VIEWPORT'; requestId: string; payload: CoastalStaticInitPayload }
  | { type: 'EVAL_TIMESTEP'; requestId: string; payload: CoastalTimestepPayload };

export type CoastalHeatmapWorkerResponse =
  | {
      type: 'VIEWPORT_READY';
      requestId: string;
      cellCount: number;
      estuaryCount: number;
      elapsedMs: number;
    }
  | {
      type: 'TIMESTEP_RESULT';
      requestId: string;
      offsetHours: number;
      cells: CoastalEvaluatedCell[];
      elapsedMs: number;
    }
  | {
      type: 'ERROR';
      requestId: string;
      message: string;
    };

export function runCoastalStaticPass(payload: CoastalStaticInitPayload): CoastalStaticCache {
  const t0 = performance.now();
  if (payload.terrainChunks && payload.terrainChunks.length > 0) {
    for (const item of payload.terrainChunks) {
      registerTerrainChunk(item.key, item.chunk);
    }
  }
  const maxReachM = payload.maxReachM ?? 200;
  const rawCells = buildNearshoreCoastalRibbon(payload.waterFeatures, payload.bounds, {
    maxReachM,
    alongSpacingM: payload.alongSpacingM,
    offshoreSteps: payload.offshoreSteps,
    maxCells: payload.maxCells,
    prohibitedZones: payload.prohibitedZones,
    excludeProhibited: payload.excludeProhibited ?? true,
  });

  const staticCells: CoastalStaticCellWithTerrain[] = rawCells.map((cell) => ({
    ...cell,
    terrain: resolveTerrainFeatures(cell.lat, cell.lng, {
      fallbackDepthM: payload.fallbackDepthM,
    }),
  }));

  const osmMouths = detectOsmRiverMouths(payload.waterFeatures);
  const mergedEstuaries: EstuaryMouth[] = [
    ...(payload.estuaries ?? []),
    ...osmMouths,
  ];

  return {
    staticCells,
    mergedEstuaries,
    maxReachM,
    computedAtMs: Math.round((performance.now() - t0) * 100) / 100,
  };
}

export function runCoastalDynamicPass(
  cache: CoastalStaticCache,
  payload: CoastalTimestepPayload
): CoastalTimestepResult {
  const t0 = performance.now();
  const dischargeMap = payload.dischargeByEstuaryId ?? {};
  const precip72h = payload.precip72hMm ?? 0;

  const rawCells: CoastalEvaluatedCell[] = cache.staticCells.map((sc) => {
    const dyn = computeDynamicHydroFeatures(sc, payload.currentVelMs, payload.currentDirDeg, {
      windSpeedMs: payload.windSpeedMs,
      windDirFromDeg: payload.windDirFromDeg,
      waveHeightM: payload.waveHeightM,
      waveDirFromDeg: payload.waveDirFromDeg,
      wavePeriodS: payload.wavePeriodS,
      depthM: sc.terrain.depthM,
    });
    const plume = evaluateFreshwaterPlume(
      sc.lat,
      sc.lng,
      cache.mergedEstuaries,
      dischargeMap,
      payload.currentDirDeg,
      precip72h
    );
    return {
      ...dyn,
      ...plume,
      lat: sc.lat,
      lng: sc.lng,
      distFromShoreM: sc.distFromShoreM,
      harborConstrictionIdx: sc.harborConstrictionIdx,
      depthM: sc.terrain.depthM,
      seaNormalDeg: sc.seaNormalDeg,
      alongSpacingUsedM: sc.alongSpacingUsedM,
      cornerConvexity: sc.cornerConvexity,
      slopeDeg: sc.terrain.slopeDeg,
      reefCue: sc.terrain.reefCue,
      substrate: sc.terrain.substrate,
    };
  });

  const avgSpacingM = cache.staticCells[0]?.alongSpacingUsedM ?? 50;
  const cells = computeNeighborhoodEddySeams(rawCells, avgSpacingM);

  return {
    offsetHours: payload.offsetHours,
    cells,
    elapsedMs: Math.round((performance.now() - t0) * 100) / 100,
  };
}

export function createCoastalHeatmapEngine() {
  let cache: CoastalStaticCache | null = null;

  return {
    handleMessage(req: CoastalHeatmapWorkerRequest): CoastalHeatmapWorkerResponse {
      try {
        if (req.type === 'INIT_VIEWPORT') {
          cache = runCoastalStaticPass(req.payload);
          return {
            type: 'VIEWPORT_READY',
            requestId: req.requestId,
            cellCount: cache.staticCells.length,
            estuaryCount: cache.mergedEstuaries.length,
            elapsedMs: cache.computedAtMs,
          };
        }

        if (req.type === 'EVAL_TIMESTEP') {
          if (!cache) {
            return {
              type: 'ERROR',
              requestId: req.requestId,
              message: 'Viewport static pass not initialized',
            };
          }
          const res = runCoastalDynamicPass(cache, req.payload);
          return {
            type: 'TIMESTEP_RESULT',
            requestId: req.requestId,
            offsetHours: res.offsetHours,
            cells: res.cells,
            elapsedMs: res.elapsedMs,
          };
        }

        return {
          type: 'ERROR',
          requestId: (req as { requestId?: string }).requestId ?? 'unknown',
          message: 'Unsupported worker request type',
        };
      } catch (err) {
        return {
          type: 'ERROR',
          requestId: req.requestId,
          message: err instanceof Error ? err.message : String(err),
        };
      }
    },
  };
}
