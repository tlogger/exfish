export interface WaterFeatureLike {
  properties?: Record<string, unknown>;
  geometry?: {
    type: 'Polygon' | 'MultiPolygon' | string;
    coordinates: any;
  };
}

export interface VectorMapLike {
  getZoom?: () => number;
  querySourceFeatures?: (sourceId: string, params?: { sourceLayer?: string }) => WaterFeatureLike[];
}

export interface CastingSector {
  startDeg: number;
  endDeg: number;
  centerDeg: number;
  spanDeg: number;
}

export interface AutoCastingArcResult {
  primary: CastingSector;
  secondary?: CastingSector;
  isWindShelteredByLand: boolean;
  source: 'vector_raycast' | 'fallback_seed' | 'fallback_wind' | 'fallback_default';
}

const EXCLUDED_WATER_CLASSES = new Set(['pond', 'swimming_pool']);
const NUM_RAYS = 24; // 15° step
const RAY_STEP_DEG = 360 / NUM_RAYS;

function normalizeDeg(deg: number): number {
  return ((deg % 360) + 360) % 360;
}

function offsetLatLng(lat: number, lng: number, bearingDeg: number, distM: number): [number, number] {
  const rad = (bearingDeg * Math.PI) / 180;
  const dLat = (distM * Math.cos(rad)) / 111320;
  const dLng = (distM * Math.sin(rad)) / (111320 * Math.max(0.05, Math.cos((lat * Math.PI) / 180)));
  return [lng + dLng, lat + dLat];
}

function pointInRing(pt: [number, number], ring: number[][]): boolean {
  const [px, py] = pt;
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0];
    const yi = ring[i][1];
    const xj = ring[j][0];
    const yj = ring[j][1];
    const intersect = yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi + 1e-15) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function pointInPolygonCoords(pt: [number, number], poly: number[][][]): boolean {
  if (!poly || poly.length === 0) return false;
  if (!pointInRing(pt, poly[0])) return false;
  for (let h = 1; h < poly.length; h++) {
    if (pointInRing(pt, poly[h])) return false;
  }
  return true;
}

function isPointInWaterFeatures(pt: [number, number], features: WaterFeatureLike[]): boolean {
  for (const f of features) {
    const cls = String(f.properties?.class ?? f.properties?.subclass ?? '').toLowerCase();
    if (EXCLUDED_WATER_CLASSES.has(cls)) continue;
    const geom = f.geometry;
    if (!geom) continue;
    if (geom.type === 'Polygon' && pointInPolygonCoords(pt, geom.coordinates)) {
      return true;
    }
    if (geom.type === 'MultiPolygon' && Array.isArray(geom.coordinates)) {
      for (const poly of geom.coordinates) {
        if (pointInPolygonCoords(pt, poly)) return true;
      }
    }
  }
  return false;
}

function mergeContiguousSectors(waterRayFlags: boolean[]): CastingSector[] {
  const n = waterRayFlags.length;
  if (waterRayFlags.every(Boolean)) {
    return [{ startDeg: 0, endDeg: 359, centerDeg: 0, spanDeg: 360 }];
  }
  if (waterRayFlags.every((v) => !v)) {
    return [];
  }

  // Find a false ray to start scanning so wrap-around sector is naturally contiguous
  const firstFalse = waterRayFlags.indexOf(false);
  const sectors: CastingSector[] = [];
  let inRun = false;
  let runStart = 0;
  let runLen = 0;

  for (let step = 0; step <= n; step++) {
    const idx = (firstFalse + step) % n;
    const isWater = step < n ? waterRayFlags[idx] : false;
    if (isWater && !inRun) {
      inRun = true;
      runStart = idx;
      runLen = 1;
    } else if (isWater && inRun) {
      runLen++;
    } else if (!isWater && inRun) {
      inRun = false;
      const spanDeg = runLen * RAY_STEP_DEG;
      const startDeg = normalizeDeg(runStart * RAY_STEP_DEG - RAY_STEP_DEG * 0.5);
      const endDeg = normalizeDeg(startDeg + spanDeg);
      const centerDeg = normalizeDeg(startDeg + spanDeg * 0.5);
      sectors.push({
        startDeg: Math.round(startDeg),
        endDeg: Math.round(endDeg),
        centerDeg: Math.round(centerDeg),
        spanDeg: Math.round(spanDeg),
      });
    }
  }

  return sectors.sort((a, b) => b.spanDeg - a.spanDeg);
}

/**
 * OpenFreeMap MapLibre 벡터 타일(source-layer: 'water') 기반 24방위 로컬 레이캐스트 Auto Casting Arc
 * - L자 방파제/피어 등 복수 수역 섹터 감지 시 secondary 고스트 아크 반환 (Flip Side / 反対側 지원)
 * - 풍상 육지 차폐(isWindShelteredByLand)는 참고 배지 전용이며 파고 No-Go를 하향하지 않음
 * - 저줌/래스터/미로드 시 3단계 폴백: ① seedArc → ② 등바람 120° → ③ 정북 120°
 */
export function computeAutoCastingArc(
  map: VectorMapLike | null | undefined,
  lat: number,
  lng: number,
  options?: {
    windDirDeg?: number;
    seedArc?: { startDeg: number; endDeg: number };
    zoom?: number;
    isRasterFallback?: boolean;
    sourceId?: string;
  }
): AutoCastingArcResult {
  const zoom = options?.zoom ?? map?.getZoom?.() ?? 14;
  const canQueryVector =
    !options?.isRasterFallback &&
    zoom >= 13 &&
    typeof map?.querySourceFeatures === 'function';

  if (canQueryVector) {
    const rawFeatures = map!.querySourceFeatures!(options?.sourceId ?? 'openmaptiles', {
      sourceLayer: 'water',
    });

    if (Array.isArray(rawFeatures) && rawFeatures.length > 0) {
      const rayFlags: boolean[] = [];
      for (let i = 0; i < NUM_RAYS; i++) {
        const bearing = i * RAY_STEP_DEG;
        let waterHits = 0;
        for (const distM of [30, 60, 100]) {
          const pt = offsetLatLng(lat, lng, bearing, distM);
          if (isPointInWaterFeatures(pt, rawFeatures)) waterHits++;
        }
        rayFlags.push(waterHits >= 2);
      }

      const sectors = mergeContiguousSectors(rayFlags);
      if (sectors.length > 0) {
        // 풍상 육지 차폐 판별 (바람이 불어오는 방향 windDirDeg 기준 150m/350m 지점이 모두 수역이 아니면 육지 차폐)
        let isWindShelteredByLand = false;
        if (typeof options?.windDirDeg === 'number' && Number.isFinite(options.windDirDeg)) {
          const upwindBearing = normalizeDeg(options.windDirDeg);
          const nearUpwindWater = isPointInWaterFeatures(
            offsetLatLng(lat, lng, upwindBearing, 150),
            rawFeatures
          );
          const farUpwindWater = isPointInWaterFeatures(
            offsetLatLng(lat, lng, upwindBearing, 350),
            rawFeatures
          );
          isWindShelteredByLand = !nearUpwindWater && !farUpwindWater;
        }

        return {
          primary: sectors[0],
          secondary: sectors.length > 1 ? sectors[1] : undefined,
          isWindShelteredByLand,
          source: 'vector_raycast',
        };
      }
    }
  }

  // Fallback Tier 1: 시드 사전 각도
  if (options?.seedArc) {
    const startDeg = normalizeDeg(options.seedArc.startDeg);
    const endDeg = normalizeDeg(options.seedArc.endDeg);
    const spanDeg = normalizeDeg(endDeg - startDeg) || 120;
    return {
      primary: {
        startDeg: Math.round(startDeg),
        endDeg: Math.round(endDeg),
        centerDeg: Math.round(normalizeDeg(startDeg + spanDeg * 0.5)),
        spanDeg: Math.round(spanDeg),
      },
      isWindShelteredByLand: false,
      source: 'fallback_seed',
    };
  }

  // Fallback Tier 2: 등바람 방향 120°
  if (typeof options?.windDirDeg === 'number' && Number.isFinite(options.windDirDeg)) {
    const downwind = normalizeDeg(options.windDirDeg + 180);
    return {
      primary: {
        startDeg: Math.round(normalizeDeg(downwind - 60)),
        endDeg: Math.round(normalizeDeg(downwind + 60)),
        centerDeg: Math.round(downwind),
        spanDeg: 120,
      },
      isWindShelteredByLand: false,
      source: 'fallback_wind',
    };
  }

  // Fallback Tier 3: 정북 120°
  return {
    primary: { startDeg: 300, endDeg: 60, centerDeg: 0, spanDeg: 120 },
    isWindShelteredByLand: false,
    source: 'fallback_default',
  };
}
