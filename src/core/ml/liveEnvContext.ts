/**
 * 실시간 ML 환경 컨텍스트 연동 모듈
 * - 동해 에크만 용승 지수(48h) + 실측/예보 24h 수온 변화량 산출
 * - 반경 10km 이내 하구(최대 2곳) Open-Meteo GloFAS v4 유량 조회 및 플룸 요약
 */
import React from 'react';
import krEstuariesRaw from '../../data/krEstuaries.json';
import type { MarineData, RiverDischargeData, WeatherData } from '../../types';
import type { CoastRegion } from '../../utils/speciesDatabase';
import { computeEkmanUpwelling48h } from '../../utils/upwellingApi';
import { fetchRiverDischargeData } from '../../utils/weatherApi';
import { haversineDistanceMeters } from '../../utils/zoneSpatial';
import type { EstuaryDischargeMap } from '../geometry/coastlineHydroEngine';
import { resolveTerrainFeatures } from '../geometry/terrainFeatureStore';
import { classifyMlCoastRegion } from './speciesSelector';
import type { MlCoastRegion, MlColdWaterContext, MlHydroContext } from './types';

export interface NearbyEstuary {
  id: string;
  name: string;
  region: string;
  lat: number;
  lng: number;
  basinAreaKm2?: number;
  baselineDischargeM3s: number;
  hasEstuaryDam: boolean;
  distanceM: number;
}

export interface LiveEstuarySummary {
  nearestEstuaryId: string;
  nearestEstuaryName: string;
  estuaryDistM: number;
  dischargeM3s: number;
  baselineMedianM3s: number;
  dischargeAnomalyRatio: number;
  freshwaterPlumeIdx: number;
}

export interface LiveEstuaryFetchResult {
  dischargeByEstuaryId: EstuaryDischargeMap;
  summary: LiveEstuarySummary | null;
}

export interface LiveMlEnvContextResult {
  region: MlCoastRegion;
  coldWater: MlColdWaterContext;
  estuarySummary: LiveEstuarySummary | null;
  dischargeByEstuaryId: EstuaryDischargeMap;
  hydroPatch: Partial<MlHydroContext>;
  isLoadingEstuary: boolean;
}

const KR_ESTUARIES_LIST = (krEstuariesRaw as Array<Record<string, unknown>>).map((e) => ({
  id: String(e.id ?? e.name ?? ''),
  name: String(e.name ?? ''),
  region: String(e.region ?? 'SOUTH'),
  lat: Number(e.lat),
  lng: Number(e.lng),
  basinAreaKm2: typeof e.basinAreaKm2 === 'number' ? e.basinAreaKm2 : undefined,
  baselineDischargeM3s:
    typeof e.baselineDischargeM3s === 'number' && Number.isFinite(e.baselineDischargeM3s)
      ? e.baselineDischargeM3s
      : 15,
  hasEstuaryDam: Boolean(e.hasEstuaryDam),
}));

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

/**
 * 동해 해역의 최근 48h 풍응력 에크만 용승 지수와 24h 수온 변화량을 산출합니다.
 * - 타 해역(WEST/SOUTH/JEJU)은 에크만 용승 지수 0 반환
 */
export function resolveColdWaterFromWeather(
  region: CoastRegion,
  weather: WeatherData | null | undefined,
  marine: MarineData | null | undefined,
  targetOffsetHours = 0
): MlColdWaterContext {
  if (region !== 'EAST' || !weather) {
    return { ekmanUpwellingIdx48h: 0, sstObsDelta24h: 0 };
  }

  const wsArr = weather.hourly?.windSpeed ?? [];
  const wdArr = weather.hourly?.windDirection ?? [];
  let ekmanUpwellingIdx48h = 0;

  if (wsArr.length > 0 && wdArr.length > 0) {
    const avail = Math.min(wsArr.length, wdArr.length);
    const endIdx =
      targetOffsetHours > 0
        ? Math.min(avail, Math.max(1, Math.round(targetOffsetHours) + 1))
        : Math.min(avail, 48);
    const startIdx = Math.max(0, endIdx - 48);
    const sliceWs = wsArr.slice(startIdx, endIdx);
    const sliceWd = wdArr.slice(startIdx, endIdx);
    ekmanUpwellingIdx48h = computeEkmanUpwelling48h(sliceWs, sliceWd, 0).upwellingIndex48h;
  }

  let sstObsDelta24h = 0;
  const sstArr = marine?.hourly?.seaSurfaceTemp ?? [];
  if (sstArr.length >= 2) {
    const idxNow =
      targetOffsetHours > 0
        ? Math.min(sstArr.length - 1, Math.max(1, Math.round(targetOffsetHours)))
        : sstArr.length - 1;
    const idxPrev = Math.max(0, idxNow - 24);
    const nowVal = sstArr[idxNow];
    const prevVal = sstArr[idxPrev];
    if (Number.isFinite(nowVal) && Number.isFinite(prevVal)) {
      sstObsDelta24h = round2(clamp(nowVal - prevVal, -15, 15));
    }
  }

  return {
    ekmanUpwellingIdx48h,
    sstObsDelta24h,
  };
}

/**
 * 지정 좌표 반경 내 국내 주요 하구(krEstuaries.json)를 거리 오름차순으로 검색합니다.
 */
export function findNearbyEstuaries(
  lat: number,
  lng: number,
  maxDistM = 10_000
): NearbyEstuary[] {
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || maxDistM <= 0) {
    return [];
  }

  const hits: NearbyEstuary[] = [];
  for (const est of KR_ESTUARIES_LIST) {
    if (!Number.isFinite(est.lat) || !Number.isFinite(est.lng)) continue;
    const d = haversineDistanceMeters(lat, lng, est.lat, est.lng);
    if (d <= maxDistM) {
      hits.push({
        ...est,
        distanceM: Math.round(d),
      });
    }
  }

  hits.sort((a, b) => a.distanceM - b.distanceM);
  return hits;
}

type FetchDischargeFn = (
  lat: number,
  lng: number,
  options?: { pastDays?: number; forecastDays?: number; baselineFallbackM3s?: number }
) => Promise<RiverDischargeData | null>;

function computePlumeIndexFromDischarge(
  distanceM: number,
  anomalyRatio: number,
  baselineDischargeM3s: number
): number {
  const safeRatio = Math.max(0, anomalyRatio);
  const scaleRadiusM = clamp(1200 + Math.sqrt(Math.max(1, baselineDischargeM3s)) * 220, 1500, 9500);
  const distDecay = Math.exp(-Math.max(0, distanceM) / scaleRadiusM);
  const flowStrength = clamp(safeRatio / 4.0, 0.08, 1.0);
  return round2(clamp(distDecay * flowStrength, 0, 1));
}

/**
 * 반경 10km 이내 하구(최대 2곳)에 한해 GloFAS v4 유량을 조회하고 플룸 요약 정보를 반환합니다.
 * - 반경 10km 밖 외해/섬 지점은 네트워크 호출 0회로 즉시 반환
 */
export async function fetchLiveEstuaryDischarges(
  lat: number,
  lng: number,
  options?: {
    maxDistM?: number;
    maxEstuaries?: number;
    fetchDischargeFn?: FetchDischargeFn;
  }
): Promise<LiveEstuaryFetchResult> {
  const maxDistM = options?.maxDistM ?? 10_000;
  const maxEstuaries = Math.max(1, Math.min(2, options?.maxEstuaries ?? 2));
  const fetchFn = options?.fetchDischargeFn ?? fetchRiverDischargeData;

  const nearby = findNearbyEstuaries(lat, lng, maxDistM).slice(0, maxEstuaries);
  if (nearby.length === 0) {
    return { dischargeByEstuaryId: {}, summary: null };
  }

  const settled = await Promise.allSettled(
    nearby.map(async (est) => {
      const data = await fetchFn(est.lat, est.lng, {
        baselineFallbackM3s: est.baselineDischargeM3s,
      });
      return { est, data };
    })
  );

  const dischargeByEstuaryId: EstuaryDischargeMap = {};
  let summary: LiveEstuarySummary | null = null;

  for (const item of settled) {
    if (item.status !== 'fulfilled' || !item.value.data) continue;
    const { est, data } = item.value;
    const ratio = Number.isFinite(data.anomalyRatio) ? Math.max(0, data.anomalyRatio) : 1.0;
    const baseMed =
      Number.isFinite(data.baselineMedianM3s) && data.baselineMedianM3s > 0
        ? data.baselineMedianM3s
        : est.baselineDischargeM3s;

    dischargeByEstuaryId[est.id] = {
      dischargeM3s: data.dischargeM3s,
      baselineMedianM3s: baseMed,
      anomalyRatio: ratio,
    };

    if (!summary) {
      summary = {
        nearestEstuaryId: est.id,
        nearestEstuaryName: est.name,
        estuaryDistM: est.distanceM,
        dischargeM3s: data.dischargeM3s,
        baselineMedianM3s: baseMed,
        dischargeAnomalyRatio: round2(ratio),
        freshwaterPlumeIdx: computePlumeIndexFromDischarge(
          est.distanceM,
          ratio,
          est.baselineDischargeM3s
        ),
      };
    }
  }

  return { dischargeByEstuaryId, summary };
}

const HOOK_ESTUARY_CACHE_TTL_MS = 30 * 60 * 1000;
const hookEstuaryCache = new Map<string, { data: LiveEstuaryFetchResult; expiresAt: number }>();

/**
 * 컴포넌트용 실시간 ML 환경 컨텍스트 훅
 * - 동해 냉수대(용승·24h 수온변화) + 근접 하구(<=10km) GloFAS 유량 비동기 캐시 연동
 */
export function useLiveMlEnvContext(
  lat: number | undefined,
  lng: number | undefined,
  weather: WeatherData | null | undefined,
  marine: MarineData | null | undefined,
  enabled = true,
  targetOffsetHours = 0
): LiveMlEnvContextResult {
  const safeLat = typeof lat === 'number' && Number.isFinite(lat) ? lat : 35.1;
  const safeLng = typeof lng === 'number' && Number.isFinite(lng) ? lng : 129.0;
  const geo = React.useMemo(
    () => classifyMlCoastRegion(safeLat, safeLng),
    [safeLat, safeLng]
  );
  const region = geo.region;

  const coldWater = React.useMemo<MlColdWaterContext>(() => {
    if (!enabled || geo.waterDomain !== 'KR') {
      return { ekmanUpwellingIdx48h: 0, sstObsDelta24h: 0 };
    }
    return resolveColdWaterFromWeather(region as CoastRegion, weather, marine, targetOffsetHours);
  }, [enabled, geo.waterDomain, region, weather, marine, targetOffsetHours]);

  const [estuaryState, setEstuaryState] = React.useState<{
    result: LiveEstuaryFetchResult;
    isLoading: boolean;
  }>({
    result: { dischargeByEstuaryId: {}, summary: null },
    isLoading: false,
  });

  const coordKey = `${Math.round(safeLat * 100) / 100}_${Math.round(safeLng * 100) / 100}`;

  React.useEffect(() => {
    if (!enabled || typeof lat !== 'number' || typeof lng !== 'number') {
      return;
    }

    if (geo.waterDomain !== 'KR') {
      setEstuaryState({
        result: { dischargeByEstuaryId: {}, summary: null },
        isLoading: false,
      });
      return;
    }

    const nearby = findNearbyEstuaries(lat, lng, 10_000);
    if (nearby.length === 0) {
      setEstuaryState({
        result: { dischargeByEstuaryId: {}, summary: null },
        isLoading: false,
      });
      return;
    }

    const cached = hookEstuaryCache.get(coordKey);
    if (cached && cached.expiresAt > Date.now()) {
      setEstuaryState({ result: cached.data, isLoading: false });
      return;
    }

    let cancelled = false;
    setEstuaryState((prev) => ({ ...prev, isLoading: true }));

    fetchLiveEstuaryDischarges(lat, lng)
      .then((res) => {
        hookEstuaryCache.set(coordKey, {
          data: res,
          expiresAt: Date.now() + HOOK_ESTUARY_CACHE_TTL_MS,
        });
        if (!cancelled) {
          setEstuaryState({ result: res, isLoading: false });
        }
      })
      .catch(() => {
        if (!cancelled) {
          setEstuaryState({
            result: { dischargeByEstuaryId: {}, summary: null },
            isLoading: false,
          });
        }
      });

    return () => {
      cancelled = true;
    };
  }, [enabled, geo.waterDomain, lat, lng, coordKey]);

  const hydroPatch = React.useMemo<Partial<MlHydroContext>>(() => {
    const patch: Partial<MlHydroContext> = {};
    const s = estuaryState.result.summary;
    if (s) {
      patch.freshwaterPlumeIdx = s.freshwaterPlumeIdx;
      patch.dischargeAnomalyRatio = s.dischargeAnomalyRatio;
    }
    const terrain = resolveTerrainFeatures(safeLat, safeLng);
    if (terrain.source === 'chunk') {
      patch.depthM = terrain.depthM;
      patch.reefCue = terrain.reefCue;
    }
    return patch;
  }, [estuaryState.result.summary, safeLat, safeLng]);

  return {
    region,
    coldWater,
    estuarySummary: estuaryState.result.summary,
    dischargeByEstuaryId: estuaryState.result.dischargeByEstuaryId,
    hydroPatch,
    isLoadingEstuary: estuaryState.isLoading,
  };
}
