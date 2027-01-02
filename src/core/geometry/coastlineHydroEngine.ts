/**
 * 실시간 OSM MVT 해안선 밀착 리본(기본 200m 가변) + 24방위 다중반경 물길 소통도
 * + 강 하구 판별 & GloFAS 유량/조류 이류 탁수 플룸 엔진
 * - 도보 접근성(walk_access_score)은 명시적으로 배제하며, 금지구역(zoneSpatial.ts)만 마스킹합니다.
 */
import type { ProhibitedZoneFeature } from '../../types/prohibitedZone';
import { findZoneHitsAtPoint, haversineDistanceMeters } from '../../utils/zoneSpatial';
import type { WaterFeatureLike } from './waterRaycaster';

export interface CoastalBounds {
  swLat: number;
  swLng: number;
  neLat: number;
  neLng: number;
}

export interface StaticHydroMetrics {
  openness50m: number;
  openness150m: number;
  openness400m: number;
  openness1000m: number;
  harborConstrictionIdx: number; // 0(완전 외해) .. 1(폐쇄 내항)
  rayClearDistM?: number[]; // 24방위(15° 간격) 연속 수역 직진 거리 (m)
  cornerConvexity?: number; // 0(직선/오목) .. 1(방파제 끝단·돌출 곶)
}

export interface StaticRibbonCell extends StaticHydroMetrics {
  id: string;
  lat: number;
  lng: number;
  distFromShoreM: number;
  coastTangentDeg: number;
  seaNormalDeg?: number; // 해안선 접선 수직 외해 방위각 (0..360°)
  alongSpacingUsedM?: number; // 자동 조정된 연안 샘플 간격 (m)
  isProhibited: boolean;
}

export interface DynamicHydroEnvOptions {
  windSpeedMs?: number;
  windDirFromDeg?: number;
  waveHeightM?: number;
  waveDirFromDeg?: number;
  wavePeriodS?: number;
  depthM?: number;
}

export interface DynamicHydroCell {
  id: string;
  flowCoastAlignment: number; // 0(직교 차단) .. 1(연안 평행 소통)
  waterExchangeIdx: number; // 0(정체) .. 1(강한 물길 소통)
  effectiveLocalCurrentMs: number;
  currentShadowIdx: number; // 0(조류 직격/개방) .. 1(구조물 상류 차단 정체역)
  windExposure: number; // 0.18(완전 풍하 차폐) .. 1(정면 노출)
  waveExposure: number; // 0.15(완전 파도 차폐) .. 1(정면 노출)
  localWindSpeedMs: number;
  localSwellH: number;
  localChopH: number;
  effectiveWaveH: number;
  surfaceTurbulenceIdx: number; // 0..1 역풍-역조 포말·표층 수직 와류
  shallowOrbitalIdx: number; // 0..1 천수 너울 바닥 교란 (유영 곤란)
  eddySeamIdx: number; // 0..1 모서리 와류·조목 경계 지수
}

export interface EstuaryMouth {
  id: string;
  name: string;
  lat: number;
  lng: number;
  basinAreaKm2?: number;
  baselineDischargeM3s: number;
  hasEstuaryDam?: boolean;
  source: 'kr_master' | 'osm_river';
}

export interface EstuaryDischargeSnapshot {
  dischargeM3s: number;
  baselineMedianM3s: number;
  anomalyRatio: number;
}

export type EstuaryDischargeMap = Record<string, EstuaryDischargeSnapshot>;

export interface FreshwaterPlumeResult {
  nearestEstuaryId: string | null;
  estuaryProximityM: number;
  dischargeAnomalyRatio: number;
  plumeRadiusM: number;
  freshwaterPlumeIdx: number; // 0..1
  runoffTurbidityProxy: number; // 0..+
}

const EXCLUDED_MARINE_CLASSES = new Set([
  'pond',
  'swimming_pool',
  'river',
  'stream',
  'canal',
  'ditch',
  'drain',
  'lake',
]);
const NUM_RAYS = 24;
const RAY_STEP_DEG = 360 / NUM_RAYS;

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function normalizeDeg(deg: number): number {
  return ((deg % 360) + 360) % 360;
}

function offsetLatLng(lat: number, lng: number, bearingDeg: number, distM: number): [number, number] {
  const rad = (bearingDeg * Math.PI) / 180;
  const dLat = (distM * Math.cos(rad)) / 111320;
  const dLng = (distM * Math.sin(rad)) / (111320 * Math.max(0.05, Math.cos((lat * Math.PI) / 180)));
  return [lng + dLng, lat + dLat];
}

function bearingDegBetween(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const dLat = (lat2 - lat1) * 111320;
  const dLng = (lng2 - lng1) * 111320 * Math.max(0.05, Math.cos(((lat1 + lat2) * 0.5 * Math.PI) / 180));
  return normalizeDeg((Math.atan2(dLng, dLat) * 180) / Math.PI);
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

function getFeatureClass(f: WaterFeatureLike): string {
  return String(f.properties?.class ?? f.properties?.subclass ?? '').toLowerCase();
}

function isMarineFeature(f: WaterFeatureLike): boolean {
  const cls = getFeatureClass(f);
  return !EXCLUDED_MARINE_CLASSES.has(cls);
}

function extractPolygons(f: WaterFeatureLike): number[][][][] {
  const g = f.geometry;
  if (!g) return [];
  if (g.type === 'Polygon') return [g.coordinates];
  if (g.type === 'MultiPolygon' && Array.isArray(g.coordinates)) return g.coordinates;
  return [];
}

function isPointInMarineWater(pt: [number, number], marineFeatures: WaterFeatureLike[]): boolean {
  for (const f of marineFeatures) {
    for (const poly of extractPolygons(f)) {
      if (pointInPolygonCoords(pt, poly)) return true;
    }
  }
  return false;
}

function estimatePolygonMinorWidthM(ring: number[][]): number {
  if (ring.length < 3) return 0;
  let minLng = Infinity;
  let maxLng = -Infinity;
  let minLat = Infinity;
  let maxLat = -Infinity;
  for (const [lng, lat] of ring) {
    if (lng < minLng) minLng = lng;
    if (lng > maxLng) maxLng = lng;
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
  }
  const midLat = (minLat + maxLat) * 0.5;
  const hM = (maxLat - minLat) * 111320;
  const wM = (maxLng - minLng) * 111320 * Math.max(0.05, Math.cos((midLat * Math.PI) / 180));
  return Math.min(wM, hM);
}

/**
 * OSM MVT 기하학적 하구 판별:
 * - stream / canal / ditch 전면 배제
 * - 하폭 >= 20m 인 class='river' 폴리곤이 바다 수역과 직접 접합(교차/25m 이내)하는 지점만 하구 입구로 추출
 */
export function detectOsmRiverMouths(
  waterFeatures: WaterFeatureLike[],
  minRiverWidthM = 20
): EstuaryMouth[] {
  const marine = waterFeatures.filter(isMarineFeature);
  const rivers = waterFeatures.filter((f) => getFeatureClass(f) === 'river');
  if (marine.length === 0 || rivers.length === 0) return [];

  const mouths: EstuaryMouth[] = [];
  let idx = 0;

  for (const river of rivers) {
    for (const poly of extractPolygons(river)) {
      const outer = poly[0];
      if (!outer || outer.length < 3) continue;
      const minorWidth = estimatePolygonMinorWidthM(outer);
      if (minorWidth < minRiverWidthM) continue;

      const touchPts: Array<[number, number]> = [];
      for (const [lng, lat] of outer) {
        if (isPointInMarineWater([lng, lat], marine)) {
          touchPts.push([lng, lat]);
          continue;
        }
        // Check tiny 20m halo in 4 cardinal directions for boundary abutment
        let touches = false;
        for (const b of [0, 90, 180, 270]) {
          if (isPointInMarineWater(offsetLatLng(lat, lng, b, 20), marine)) {
            touches = true;
            break;
          }
        }
        if (touches) touchPts.push([lng, lat]);
      }

      if (touchPts.length > 0) {
        const avgLng = touchPts.reduce((s, p) => s + p[0], 0) / touchPts.length;
        const avgLat = touchPts.reduce((s, p) => s + p[1], 0) / touchPts.length;
        mouths.push({
          id: `osm_river_${idx++}`,
          name: String(river.properties?.name ?? `OSM River ${idx}`),
          lat: avgLat,
          lng: avgLng,
          baselineDischargeM3s: Math.max(5, Math.round(minorWidth * 0.45)),
          source: 'osm_river',
        });
      }
    }
  }

  return mouths;
}

function round3(v: number): number {
  return Math.round(v * 1000) / 1000;
}

/**
 * 24방위 rayClearDistM에서 centerDeg ± halfConeDeg 콘 평균 직진 수역 거리(m) 추출
 */
export function sampleConeClearDistM(
  rayClearDistM: number[] | undefined,
  centerDeg: number,
  halfConeDeg = 30,
  fallbackM = 500
): number {
  if (!rayClearDistM || rayClearDistM.length !== NUM_RAYS) return fallbackM;
  const normCenter = normalizeDeg(centerDeg);
  let sum = 0;
  let weightSum = 0;
  for (let i = 0; i < NUM_RAYS; i++) {
    const rayDeg = i * RAY_STEP_DEG;
    const diff = Math.abs(((rayDeg - normCenter + 540) % 360) - 180);
    if (diff <= halfConeDeg) {
      const w = 1 - 0.5 * (diff / Math.max(1, halfConeDeg));
      sum += rayClearDistM[i] * w;
      weightSum += w;
    }
  }
  return weightSum > 0 ? sum / weightSum : fallbackM;
}

/**
 * 24방위 다중반경(25/50/150/400/1000m) 개방도, 직진 수역 거리, 모서리 곡률 및 2-hop 내항 협착도 정적 연산
 */
export function computeHydroExchangeStatic(
  lat: number,
  lng: number,
  waterFeatures: WaterFeatureLike[],
  _coastTangentDeg?: number
): StaticHydroMetrics {
  const marine = waterFeatures.filter(isMarineFeature);
  if (marine.length === 0) {
    return {
      openness50m: 0.5,
      openness150m: 0.5,
      openness400m: 0.5,
      openness1000m: 0.5,
      harborConstrictionIdx: 0.2,
      rayClearDistM: new Array(NUM_RAYS).fill(500),
      cornerConvexity: 0.2,
    };
  }

  let h50 = 0;
  let h150 = 0;
  let h400 = 0;
  let h1000 = 0;
  let directEscape = 0;
  const rayClearDistM: number[] = new Array(NUM_RAYS);

  for (let i = 0; i < NUM_RAYS; i++) {
    const b = i * RAY_STEP_DEG;
    const w25 = isPointInMarineWater(offsetLatLng(lat, lng, b, 25), marine);
    const w50 = isPointInMarineWater(offsetLatLng(lat, lng, b, 50), marine);
    const w150 = isPointInMarineWater(offsetLatLng(lat, lng, b, 150), marine);
    const w400 = isPointInMarineWater(offsetLatLng(lat, lng, b, 400), marine);
    const w1000 = isPointInMarineWater(offsetLatLng(lat, lng, b, 1000), marine);
    if (w50) h50++;
    if (w150) h150++;
    if (w400) h400++;
    if (w1000) h1000++;
    if (w50 && w150 && w400) directEscape++;

    // Contiguous clear marine distance along this ray (stops at first obstacle/land hit)
    let clear = 0;
    if (w25) {
      clear = 25;
      if (w50) {
        clear = 50;
        if (w150) {
          clear = 150;
          if (w400) {
            clear = 400;
            if (w1000) clear = 1000;
          }
        }
      }
    }
    rayClearDistM[i] = clear;
  }

  const openness50m = h50 / NUM_RAYS;
  const openness150m = h150 / NUM_RAYS;
  const openness400m = h400 / NUM_RAYS;
  const openness1000m = h1000 / NUM_RAYS;
  const escapeRatio = (directEscape / NUM_RAYS) / Math.max(0.05, openness50m);

  // 방파제/곶으로 둘러싸인 내항: 50m는 넓지만 150/400m 직통 탈출률이 급감
  const minMidOuter = Math.min(openness150m, openness400m);
  const ratioConstriction = 1 - Math.min(1, minMidOuter / Math.max(0.05, openness50m));
  const escapeConstriction = 1 - Math.min(1, escapeRatio);
  const harborConstrictionIdx = round3(clamp(0.5 * ratioConstriction + 0.5 * escapeConstriction, 0, 1));

  // 방파제 끝단·돌출 곶 판별: 150m 반경 해수 둘러싸임 > 50% (직선 해안선은 ~50%로 낮음)
  const wrapConvexity = clamp((openness150m - 0.5) / 0.35, 0, 1);
  let transitionCount = 0;
  for (let i = 0; i < NUM_RAYS; i++) {
    const a = rayClearDistM[i] >= 150;
    const b = rayClearDistM[(i + 1) % NUM_RAYS] >= 150;
    if (a !== b) transitionCount++;
  }
  const tipSharpness = transitionCount >= 2 && openness150m >= 0.55 ? 0.25 : 0;
  const cornerConvexity = round3(clamp(wrapConvexity * 0.8 + tipSharpness, 0, 1));

  return {
    openness50m: round3(openness50m),
    openness150m: round3(openness150m),
    openness400m: round3(openness400m),
    openness1000m: round3(openness1000m),
    harborConstrictionIdx,
    rayClearDistM,
    cornerConvexity,
  };
}

/**
 * Pass 2 동적 물길·바람·너울 연산:
 * - 조류 상류 차단(배후 정체역)
 * - 풍상·파향 방향성 차폐
 * - 역풍-역조 잔파도 증폭 & 표층 수직 와류
 * - 천수 너울 바닥 교란 (유영 곤란)
 */
export function computeDynamicHydroFeatures(
  staticCell: StaticRibbonCell,
  currentVelMs: number,
  currentDirDeg: number,
  envOpts?: DynamicHydroEnvOptions
): DynamicHydroCell {
  const diffRad = ((currentDirDeg - staticCell.coastTangentDeg) * Math.PI) / 180;
  const flowCoastAlignment = round3(Math.abs(Math.cos(diffRad)));
  const outerNorm = Math.sqrt(clamp(staticCell.openness1000m / 0.5, 0, 1));

  const rays = staticCell.rayClearDistM;
  const hasRays = Array.isArray(rays) && rays.length === NUM_RAYS;

  // 1. Directional upstream current shadow (wake stagnation behind breakwater/headland)
  const upstreamDeg = normalizeDeg(currentDirDeg + 180);
  const upstreamClearM = hasRays
    ? sampleConeClearDistM(rays, upstreamDeg, 30, staticCell.openness1000m * 1000)
    : 500;
  const currentShadowIdx = hasRays ? round3(clamp(1 - upstreamClearM / 180, 0, 1)) : 0;

  const baseExchange =
    (1 - 0.7 * staticCell.harborConstrictionIdx) * outerNorm * (0.5 + 0.5 * flowCoastAlignment);
  const shadowAtten = hasRays ? 1 - 0.65 * currentShadowIdx : 1;
  const waterExchangeIdx = round3(clamp(baseExchange * shadowAtten, 0, 1));

  const vel = Number.isFinite(currentVelMs) ? Math.max(0, currentVelMs) : 0;
  const effectiveLocalCurrentMs = round3(vel * (0.15 + 0.85 * waterExchangeIdx));

  // 2. Directional wind & wave fetch sheltering
  const windSpeedMs = Number.isFinite(envOpts?.windSpeedMs) ? Math.max(0, envOpts!.windSpeedMs!) : 0;
  const windDirFromDeg = Number.isFinite(envOpts?.windDirFromDeg) ? normalizeDeg(envOpts!.windDirFromDeg!) : 0;
  const waveHeightM = Number.isFinite(envOpts?.waveHeightM) ? Math.max(0, envOpts!.waveHeightM!) : 0;
  const waveDirFromDeg = Number.isFinite(envOpts?.waveDirFromDeg) ? normalizeDeg(envOpts!.waveDirFromDeg!) : windDirFromDeg;
  const depthM = Number.isFinite(envOpts?.depthM) ? Math.max(0.5, envOpts!.depthM!) : 6.0;

  const windFetchM = hasRays
    ? sampleConeClearDistM(rays, windDirFromDeg, 30, 500)
    : 500;
  const windExposure = round3(clamp(0.18 + 0.82 * (windFetchM / 250), 0.18, 1));
  const localWindSpeedMs = round3(windSpeedMs * windExposure);

  const waveFetchM = hasRays
    ? sampleConeClearDistM(rays, waveDirFromDeg, 35, 500)
    : 500;
  const waveExposure = round3(clamp(0.15 + 0.85 * (waveFetchM / 250), 0.15, 1));
  const localSwellH = round3(waveHeightM * waveExposure);

  // 3. Wind-against-current chop amplification & vertical surface turbulence
  const windToDeg = normalizeDeg(windDirFromDeg + 180);
  const opposingFactor = clamp(-Math.cos(((windToDeg - currentDirDeg) * Math.PI) / 180), 0, 1);
  const curOppBoost = 1 + 0.65 * opposingFactor * clamp(effectiveLocalCurrentMs / 0.35, 0, 1);
  const localChopH = round3(windExposure * 0.014 * Math.pow(localWindSpeedMs, 1.6) * curOppBoost);
  const effectiveWaveH = round3(localSwellH + localChopH);

  const surfaceTurbulenceIdx = round3(
    clamp(
      opposingFactor * clamp((localWindSpeedMs - 2.5) / 8, 0, 1) * 0.65 +
        clamp((localChopH - 0.15) / 0.7, 0, 1) * 0.35,
      0,
      1
    )
  );

  // 4. Shallow orbital bottom disruption (strong wave in shallow water disrupts benthic feeding/navigation)
  const orbitalRatio = effectiveWaveH / Math.max(0.8, depthM);
  const shallowOrbitalIdx = round3(clamp((orbitalRatio - 0.16) / 0.34, 0, 1));

  return {
    id: staticCell.id,
    flowCoastAlignment,
    waterExchangeIdx,
    effectiveLocalCurrentMs,
    currentShadowIdx,
    windExposure,
    waveExposure,
    localWindSpeedMs,
    localSwellH,
    localChopH,
    effectiveWaveH,
    surfaceTurbulenceIdx,
    shallowOrbitalIdx,
    eddySeamIdx: 0,
  };
}

/**
 * 인접 셀 간 유속 구배(전단, shear)와 방파제 모서리 곡률을 결합해
 * 조목/와류 경계 지수(eddySeamIdx) 및 끝단 가속 보정을 산출합니다.
 */
export function computeNeighborhoodEddySeams<
  T extends DynamicHydroCell & {
    lat: number;
    lng: number;
    cornerConvexity?: number;
  },
>(cells: T[], spacingM = 50): T[] {
  if (cells.length === 0) return cells;
  const maxR = Math.max(45, spacingM * 2.2);

  return cells.map((c, i) => {
    let maxDeltaVel = 0;
    for (let j = 0; j < cells.length; j++) {
      if (i === j) continue;
      const o = cells[j];
      if (Math.abs(c.lat - o.lat) > 0.004 || Math.abs(c.lng - o.lng) > 0.005) continue;
      const d = haversineDistanceMeters(c.lat, c.lng, o.lat, o.lng);
      if (d <= maxR) {
        const dv = Math.abs(c.effectiveLocalCurrentMs - o.effectiveLocalCurrentMs);
        if (dv > maxDeltaVel) maxDeltaVel = dv;
      }
    }
    const shearIdx = clamp(maxDeltaVel / 0.35, 0, 1);
    const convexity = clamp(c.cornerConvexity ?? 0, 0, 1);
    const eddySeamIdx = round3(
      clamp(
        0.55 * shearIdx +
          0.35 * convexity * clamp(c.waterExchangeIdx / 0.6, 0, 1) +
          0.10 * clamp(c.effectiveLocalCurrentMs / 0.5, 0, 1) -
          0.25 * c.surfaceTurbulenceIdx,
        0,
        1
      )
    );
    const boostedCur = round3(c.effectiveLocalCurrentMs * (1 + 0.18 * eddySeamIdx));
    return {
      ...c,
      eddySeamIdx,
      effectiveLocalCurrentMs: boostedCur,
    };
  });
}

interface ShoreSegment {
  lng1: number;
  lat1: number;
  lng2: number;
  lat2: number;
  segLenM: number;
  tangentDeg: number;
  normalA: number;
  normalB: number;
}

/**
 * 해안선 밀착 리본 후보점 생성 (0 < distFromShoreM <= maxReachM, 기본 200m 가변)
 * - 뷰포트 내 모든 외곽 링 & 내부 홀(방파제/섬) 세그먼트를 먼저 수집한 뒤 총 길이 기반으로 균등 배분
 * - 금지구역(zoneSpatial.ts) 마스킹만 수행하며 도보 접근성(walkAccessScore)은 포함하지 않음
 */
export function buildNearshoreCoastalRibbon(
  waterFeatures: WaterFeatureLike[],
  bounds: CoastalBounds,
  options?: {
    maxReachM?: number;
    alongSpacingM?: number;
    offshoreSteps?: number;
    maxCells?: number;
    prohibitedZones?: ProhibitedZoneFeature[];
    excludeProhibited?: boolean;
  }
): StaticRibbonCell[] {
  const marine = waterFeatures.filter(isMarineFeature);
  if (marine.length === 0) return [];

  const maxReachM = clamp(options?.maxReachM ?? 200, 30, 500);
  const requestedSpacingM = Math.max(15, options?.alongSpacingM ?? 80);
  const offshoreSteps = Math.max(1, Math.min(5, Math.round(options?.offshoreSteps ?? 3)));
  const maxCells = Math.max(10, options?.maxCells ?? 180);
  const zones = options?.prohibitedZones ?? [];
  const excludeProhibited = options?.excludeProhibited ?? true;

  const stepFractions =
    offshoreSteps === 1
      ? [0.5]
      : Array.from({ length: offshoreSteps }, (_, i) => (i + 1) / (offshoreSteps + 0.25));

  // Pass A: collect ALL shoreline segments inside bounds (including island/breakwater hole rings!)
  const segments: ShoreSegment[] = [];
  let totalShoreLenM = 0;

  for (const feat of marine) {
    for (const poly of extractPolygons(feat)) {
      for (const ring of poly) {
        if (!ring || ring.length < 2) continue;
        for (let i = 0; i < ring.length - 1; i++) {
          const [lng1, lat1] = ring[i];
          const [lng2, lat2] = ring[i + 1];
          const midLat = (lat1 + lat2) * 0.5;
          const midLng = (lng1 + lng2) * 0.5;
          const inBounds =
            (midLat >= bounds.swLat && midLat <= bounds.neLat && midLng >= bounds.swLng && midLng <= bounds.neLng) ||
            (lat1 >= bounds.swLat && lat1 <= bounds.neLat && lng1 >= bounds.swLng && lng1 <= bounds.neLng) ||
            (lat2 >= bounds.swLat && lat2 <= bounds.neLat && lng2 >= bounds.swLng && lng2 <= bounds.neLng);
          if (!inBounds) continue;

          const segLenM = haversineDistanceMeters(lat1, lng1, lat2, lng2);
          if (segLenM < 10) continue;

          const tangentDeg = bearingDegBetween(lat1, lng1, lat2, lng2);
          segments.push({
            lng1,
            lat1,
            lng2,
            lat2,
            segLenM,
            tangentDeg,
            normalA: normalizeDeg(tangentDeg + 90),
            normalB: normalizeDeg(tangentDeg - 90),
          });
          totalShoreLenM += segLenM;
        }
      }
    }
  }

  if (segments.length === 0 || totalShoreLenM <= 0) return [];

  // Auto-fit spacing so <= maxCells distributes uniformly across the ENTIRE visible shoreline
  const targetAlongCount = Math.max(8, Math.floor(maxCells / offshoreSteps));
  const autoSpacingM = totalShoreLenM / targetAlongCount;
  const effectiveAlongSpacingM = clamp(Math.max(autoSpacingM, requestedSpacingM * 0.35), 10, 400);

  // Pass B: walk segments uniformly via continuous arc-length cursor
  const cells: StaticRibbonCell[] = [];
  let seq = 0;
  let distCarry = effectiveAlongSpacingM * 0.5;

  for (const seg of segments) {
    if (cells.length >= maxCells) break;

    let posM = distCarry;
    while (posM <= seg.segLenM) {
      if (cells.length >= maxCells) break;
      const t = seg.segLenM > 0 ? posM / seg.segLenM : 0.5;
      const baseLat = seg.lat1 + (seg.lat2 - seg.lat1) * t;
      const baseLng = seg.lng1 + (seg.lng2 - seg.lng1) * t;

      if (
        baseLat >= bounds.swLat &&
        baseLat <= bounds.neLat &&
        baseLng >= bounds.swLng &&
        baseLng <= bounds.neLng
      ) {
        // Determine seaward perpendicular normal pointing into marine polygon
        const testA = offsetLatLng(baseLat, baseLng, seg.normalA, 12);
        const testB = offsetLatLng(baseLat, baseLng, seg.normalB, 12);
        const inA = isPointInMarineWater(testA, marine);
        const inB = isPointInMarineWater(testB, marine);
        if (inA !== inB) {
          const seaNormalDeg = inA ? seg.normalA : seg.normalB;

          for (const frac of stepFractions) {
            if (cells.length >= maxCells) break;
            const distM = Math.min(maxReachM, Math.round(maxReachM * frac * 10) / 10);
            const [candLng, candLat] = offsetLatLng(baseLat, baseLng, seaNormalDeg, distM);
            if (!isPointInMarineWater([candLng, candLat], marine)) continue;

            const hits = zones.length > 0 ? findZoneHitsAtPoint(candLat, candLng, zones) : [];
            const isProhibited = hits.length > 0;
            if (isProhibited && excludeProhibited) continue;

            const hydro = computeHydroExchangeStatic(candLat, candLng, marine, seg.tangentDeg);
            cells.push({
              id: `rib_${seq++}`,
              lat: candLat,
              lng: candLng,
              distFromShoreM: distM,
              coastTangentDeg: Math.round(seg.tangentDeg),
              seaNormalDeg: Math.round(seaNormalDeg),
              alongSpacingUsedM: Math.round(effectiveAlongSpacingM * 10) / 10,
              isProhibited,
              ...hydro,
            });
          }
        }
      }

      posM += effectiveAlongSpacingM;
    }

    distCarry = posM - seg.segLenM;
    if (distCarry < 0) distCarry = 0;
  }

  return cells;
}

/**
 * 민물 탁수 유량 이상 배율(R_Q), 유량별 특성 반경(L_plume), 조류 방향성 이류 보정을 반영한
 * 하구 담수 플룸/탁도 영향 지수 계산
 */
export function evaluateFreshwaterPlume(
  lat: number,
  lng: number,
  estuaries: EstuaryMouth[],
  dischargeByEstuaryId: EstuaryDischargeMap,
  currentDirDeg: number,
  precip72hMm = 0
): FreshwaterPlumeResult {
  const safePrecip = Number.isFinite(precip72hMm) && precip72hMm > 0 ? precip72hMm : 0;
  if (!estuaries || estuaries.length === 0) {
    return {
      nearestEstuaryId: null,
      estuaryProximityM: 3000,
      dischargeAnomalyRatio: 1,
      plumeRadiusM: 0,
      freshwaterPlumeIdx: 0,
      runoffTurbidityProxy: 0,
    };
  }

  let bestId: string | null = null;
  let bestDistM = Infinity;
  let bestAnomaly = 1;
  let bestRadius = 200;
  let bestPlume = 0;

  const curRad = (currentDirDeg * Math.PI) / 180;
  const curUx = Math.sin(curRad);
  const curUy = Math.cos(curRad);

  for (const est of estuaries) {
    const distM = haversineDistanceMeters(lat, lng, est.lat, est.lng);
    if (distM > 15_000 && bestId !== null) continue;

    const snap = dischargeByEstuaryId[est.id];
    const qBase = Math.max(1, snap?.baselineMedianM3s ?? est.baselineDischargeM3s ?? 1);
    const qNow = snap?.dischargeM3s ?? qBase;
    const anomalyRatio = snap?.anomalyRatio ?? qNow / qBase;

    const plumeRadiusM = clamp(250 * Math.pow(Math.max(1, qNow), 0.45), 200, 10_000);

    // 하구 -> 포인트 단위벡터와 조류 방향 내적 (하류 최대 2.2x 확장, 상류는 외해 청수 유입으로 0.18x까지 급감)
    let advectionMult = 1.0;
    if (distM > 1) {
      const brgRad = (bearingDegBetween(est.lat, est.lng, lat, lng) * Math.PI) / 180;
      const dot = Math.sin(brgRad) * curUx + Math.cos(brgRad) * curUy;
      advectionMult = dot >= 0 ? 1 + 1.2 * dot : Math.max(0.18, 1 + 0.82 * dot);
    }
    const effectiveLenM = Math.max(100, plumeRadiusM * advectionMult);

    const decay = Math.exp(-distM / effectiveLenM);
    const dischargeStrength = clamp((anomalyRatio - 0.5) / 4.5, 0.05, 1.0);
    const precipBoost = 1 + Math.min(0.6, Math.log1p(safePrecip) * 0.12);
    const plumeIdx = clamp(decay * dischargeStrength * precipBoost, 0, 1);

    if (plumeIdx > bestPlume || (bestId === null && distM < bestDistM)) {
      bestId = est.id;
      bestDistM = distM;
      bestAnomaly = anomalyRatio;
      bestRadius = plumeRadiusM;
      bestPlume = plumeIdx;
    }
  }

  const clampedDist = Math.min(15_000, Math.round(bestDistM));
  const runoffTurbidityProxy =
    Math.round((Math.log1p(safePrecip) * Math.exp(-clampedDist / 1200) * 0.35 + bestPlume * 1.2) * 1000) / 1000;

  return {
    nearestEstuaryId: bestId,
    estuaryProximityM: clampedDist,
    dischargeAnomalyRatio: Math.round(bestAnomaly * 1000) / 1000,
    plumeRadiusM: Math.round(bestRadius),
    freshwaterPlumeIdx: Math.round(bestPlume * 1000) / 1000,
    runoffTurbidityProxy,
  };
}
