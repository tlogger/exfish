import type { MapCanvasBridge } from '../components/mapCanvasTypes';
import { getOpenMeteoEndpointUrl } from './weatherApi';

export interface WindGridBounds {
  minLat: number;
  maxLat: number;
  minLng: number;
  maxLng: number;
}

export interface WindGridSpec {
  cacheKey: string;
  rows: number;
  cols: number;
  minLat: number;
  maxLat: number;
  minLng: number;
  maxLng: number;
  lats: number[]; // length = rows * cols (row-major: r * cols + c, r=0 is minLat)
  lngs: number[]; // length = rows * cols
}

export interface WindGridField {
  spec: WindGridSpec;
  hours: number; // e.g., 25 (+0h .. +24h)
  /** u[hourIdx][r * cols + c] = 동향(Eastward) 풍속 성분 (m/s, 서풍 > 0, 동풍 < 0) */
  uByHour: Float32Array[];
  /** v[hourIdx][r * cols + c] = 북향(Northward) 풍속 성분 (m/s, 남풍 > 0, 북풍 < 0) */
  vByHour: Float32Array[];
  fetchedAt: number;
}

export interface ScreenVectorField {
  cols: number;
  rows: number;
  width: number;
  height: number;
  /** Number of screen grid cells successfully projected via bridge.screenToLatLng */
  validCount: number;
  /** packed [uPxPerSec, vPxPerSec, speedMs] * (cols * rows) */
  data: Float32Array;
}

export interface LocalWindAnchor {
  lat: number;
  lng: number;
  speedMs: number;
  directionDeg: number; // meteorological FROM direction (0=N, 90=E)
}

const WIND_GRID_CACHE_TTL_MS = 30 * 60 * 1000; // 30분 캐시 (Vercel Edge CDN과 동기화)
const memoryWindGridCache = new Map<string, WindGridField>();
const inFlightWindGrid = new Map<string, Promise<WindGridField | null>>();

/**
 * 기상학 풍속(m/s)·풍향(불어오는 방위각 deg, 0=북풍, 90=동풍, 180=남풍, 270=서풍)을
 * 지구 좌표계 이동 벡터 (u: 동향+, v: 북향+)로 변환합니다.
 */
export function meteorologicalToUV(speedMs: number, directionFromDeg: number): { u: number; v: number } {
  if (!Number.isFinite(speedMs) || !Number.isFinite(directionFromDeg) || speedMs <= 0) {
    return { u: 0, v: 0 };
  }
  const rad = (directionFromDeg * Math.PI) / 180;
  const u = -speedMs * Math.sin(rad);
  const v = -speedMs * Math.cos(rad);
  return {
    u: Math.abs(u) < 1e-9 ? 0 : u,
    v: Math.abs(v) < 1e-9 ? 0 : v,
  };
}

/**
 * 뷰포트 경계와 줌 레벨에 따라 CDN 캐시 적중률을 극대화하는
 * 고정 양자화 매크로 격자(6×6 = 36포인트)를 생성합니다.
 */
export function buildSnappedWindGrid(bounds: WindGridBounds, zoomLevel: number): WindGridSpec {
  const rows = 6;
  const cols = 6;

  // 줌 레벨별 스냅 스텝 (광역일수록 거친 고정 격자로 스냅 -> 전 사용자 CDN 공유 극대화)
  const rawLatSpan = Math.max(0.15, bounds.maxLat - bounds.minLat);
  const rawLngSpan = Math.max(0.15, bounds.maxLng - bounds.minLng);
  const snapStep =
    zoomLevel >= 11 || rawLatSpan >= 6
      ? 1.0
      : zoomLevel >= 8 || rawLatSpan >= 2
      ? 0.5
      : 0.2;

  const padLat = Math.max(snapStep * 0.5, rawLatSpan * 0.15);
  const padLng = Math.max(snapStep * 0.5, rawLngSpan * 0.15);

  const minLat = Math.max(-80, Math.floor((bounds.minLat - padLat) / snapStep) * snapStep);
  const maxLat = Math.min(80, Math.ceil((bounds.maxLat + padLat) / snapStep) * snapStep);
  const minLng = Math.max(-180, Math.floor((bounds.minLng - padLng) / snapStep) * snapStep);
  const maxLng = Math.min(180, Math.ceil((bounds.maxLng + padLng) / snapStep) * snapStep);

  const safeMaxLat = maxLat > minLat ? maxLat : minLat + snapStep;
  const safeMaxLng = maxLng > minLng ? maxLng : minLng + snapStep;

  const lats: number[] = [];
  const lngs: number[] = [];
  const dLat = (safeMaxLat - minLat) / (rows - 1);
  const dLng = (safeMaxLng - minLng) / (cols - 1);

  for (let r = 0; r < rows; r++) {
    const lat = Number((minLat + r * dLat).toFixed(2));
    for (let c = 0; c < cols; c++) {
      const lng = Number((minLng + c * dLng).toFixed(2));
      lats.push(lat);
      lngs.push(lng);
    }
  }

  const cacheKey = `wg_v1_${rows}x${cols}_${minLat.toFixed(1)}_${safeMaxLat.toFixed(1)}_${minLng.toFixed(1)}_${safeMaxLng.toFixed(1)}`;
  return {
    cacheKey,
    rows,
    cols,
    minLat,
    maxLat: safeMaxLat,
    minLng,
    maxLng: safeMaxLng,
    lats,
    lngs,
  };
}

/**
 * Open-Meteo 배치 다중 좌표 API(단 1회 HTTP GET)로 36개 격자점의
 * 현재(+0h) ~ 미래(+24h) 25시간 풍향·풍속 벡터 필드를 취득합니다.
 */
export async function fetchWindGridField(spec: WindGridSpec): Promise<WindGridField | null> {
  const cached = memoryWindGridCache.get(spec.cacheKey);
  if (cached && Date.now() - cached.fetchedAt < WIND_GRID_CACHE_TTL_MS) {
    return cached;
  }

  const pending = inFlightWindGrid.get(spec.cacheKey);
  if (pending) return pending;

  const promise = (async (): Promise<WindGridField | null> => {
    const latParam = spec.lats.join(',');
    const lngParam = spec.lngs.join(',');
    const query = `latitude=${latParam}&longitude=${lngParam}&current=wind_speed_10m,wind_direction_10m&hourly=wind_speed_10m,wind_direction_10m&models=ecmwf_ifs&wind_speed_unit=ms&forecast_days=2&timezone=auto`;
    const primaryUrl = `${getOpenMeteoEndpointUrl('forecast')}?${query}`;
    const directUrl = `https://api.open-meteo.com/v1/forecast?${query}`;

    const fetchJson = async (url: string): Promise<any[] | null> => {
      try {
        const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
        if (!res.ok) return null;
        const raw = await res.json();
        const items: any[] = Array.isArray(raw) ? raw : [raw];
        return items.length >= spec.rows * spec.cols ? items : null;
      } catch {
        return null;
      }
    };

    try {
      let items = await fetchJson(primaryUrl);
      if (!items && primaryUrl !== directUrl) {
        items = await fetchJson(directUrl);
      }
      if (!items) return null;

      const totalNodes = spec.rows * spec.cols;

      const HOURS = 25; // +0h .. +24h
      const uByHour: Float32Array[] = Array.from({ length: HOURS }, () => new Float32Array(totalNodes));
      const vByHour: Float32Array[] = Array.from({ length: HOURS }, () => new Float32Array(totalNodes));

      // 현재 시각 인덱스 찾기 (첫 번째 노드의 current.time 기준)
      const firstItem = items[0];
      const hourlyTimes: string[] = firstItem?.hourly?.time || [];
      const curTimeStr: string = firstItem?.current?.time || '';
      const curHourPrefix = curTimeStr.slice(0, 13); // "YYYY-MM-DDTHH"
      let startIdx = hourlyTimes.findIndex((t) => typeof t === 'string' && t.startsWith(curHourPrefix));
      if (startIdx < 0) startIdx = 0;

      for (let i = 0; i < totalNodes; i++) {
        const item = items[i];
        const curSpd = Number(item?.current?.wind_speed_10m ?? 0);
        const curDir = Number(item?.current?.wind_direction_10m ?? 0);
        const curUV = meteorologicalToUV(curSpd, curDir);
        uByHour[0][i] = curUV.u;
        vByHour[0][i] = curUV.v;

        const hSpd: number[] = item?.hourly?.wind_speed_10m || [];
        const hDir: number[] = item?.hourly?.wind_direction_10m || [];
        for (let h = 1; h < HOURS; h++) {
          const idx = Math.min(hSpd.length - 1, startIdx + h);
          const s = idx >= 0 && Number.isFinite(Number(hSpd[idx])) ? Number(hSpd[idx]) : curSpd;
          const d = idx >= 0 && Number.isFinite(Number(hDir[idx])) ? Number(hDir[idx]) : curDir;
          const uv = meteorologicalToUV(s, d);
          uByHour[h][i] = uv.u;
          vByHour[h][i] = uv.v;
        }
      }

      const field: WindGridField = {
        spec,
        hours: HOURS,
        uByHour,
        vByHour,
        fetchedAt: Date.now(),
      };
      memoryWindGridCache.set(spec.cacheKey, field);
      return field;
    } catch (err) {
      console.warn('[windGridField] Batch wind grid fetch failed:', err);
      return null;
    } finally {
      inFlightWindGrid.delete(spec.cacheKey);
    }
  })();

  inFlightWindGrid.set(spec.cacheKey, promise);
  return promise;
}

/**
 * 임의의 (lat, lng) 위치에서 격자 벡터 필드의 쌍선형 보간(Bilinear Interpolation) 결과를 O(1)로 반환합니다.
 */
export function sampleWindAtLatLng(
  field: WindGridField,
  lat: number,
  lng: number,
  hourOffset = 0
): { u: number; v: number; speedMs: number } {
  const { spec } = field;
  const hIdx = Math.max(0, Math.min(field.hours - 1, Math.round(hourOffset)));
  const uArr = field.uByHour[hIdx];
  const vArr = field.vByHour[hIdx];

  const latFrac = Math.max(0, Math.min(1, (lat - spec.minLat) / Math.max(1e-6, spec.maxLat - spec.minLat)));
  const lngFrac = Math.max(0, Math.min(1, (lng - spec.minLng) / Math.max(1e-6, spec.maxLng - spec.minLng)));

  const fy = latFrac * (spec.rows - 1);
  const fx = lngFrac * (spec.cols - 1);

  const r0 = Math.min(spec.rows - 2, Math.floor(fy));
  const c0 = Math.min(spec.cols - 2, Math.floor(fx));
  const r1 = r0 + 1;
  const c1 = c0 + 1;

  const ty = fy - r0;
  const tx = fx - c0;

  const i00 = r0 * spec.cols + c0;
  const i01 = r0 * spec.cols + c1;
  const i10 = r1 * spec.cols + c0;
  const i11 = r1 * spec.cols + c1;

  const u0 = uArr[i00] * (1 - tx) + uArr[i01] * tx;
  const u1 = uArr[i10] * (1 - tx) + uArr[i11] * tx;
  const u = u0 * (1 - ty) + u1 * ty;

  const v0 = vArr[i00] * (1 - tx) + vArr[i01] * tx;
  const v1 = vArr[i10] * (1 - tx) + vArr[i11] * tx;
  const v = v0 * (1 - ty) + v1 * ty;

  return { u, v, speedMs: Math.hypot(u, v) };
}

/**
 * 뷰포트 또는 시간 오프셋 변경 시 단 1회 호출되어 64×64 화면 공간 벡터 필드(Float32Array)를 생성합니다.
 * 이후 30fps 애니메이션 루프에서는 지도 투영(project)을 전혀 호출하지 않고 O(1) 배열 조회만으로 파티클을 이동시킵니다.
 */
export function buildScreenVectorField(
  field: WindGridField,
  bridge: MapCanvasBridge,
  width: number,
  height: number,
  hourOffset: number,
  localAnchor?: LocalWindAnchor | null,
  blendLocalWeight = 0,
  offsetX = 0,
  offsetY = 0
): ScreenVectorField {
  const cols = 48;
  const rows = 48;
  const data = new Float32Array(cols * rows * 3);
  const anchorUV = localAnchor ? meteorologicalToUV(localAnchor.speedMs, localAnchor.directionDeg) : null;
  const wLocal = anchorUV ? Math.max(0, Math.min(1, blendLocalWeight)) : 0;

  // 화면 픽셀 속도 스케일 (m/s -> px/sec, 약풍도 흐름이 보이고 강풍은 역동적으로)
  const pxScale = 7.5;
  let validCount = 0;

  for (let r = 0; r < rows; r++) {
    const sy = ((r + 0.5) / rows) * height;
    for (let c = 0; c < cols; c++) {
      const sx = ((c + 0.5) / cols) * width;
      const geo = bridge.screenToLatLng(offsetX + sx, offsetY + sy);
      const outIdx = (r * cols + c) * 3;
      if (!geo) {
        data[outIdx] = 0;
        data[outIdx + 1] = 0;
        data[outIdx + 2] = 0;
        continue;
      }

      validCount++;
      const sampled = sampleWindAtLatLng(field, geo.lat, geo.lng, hourOffset);
      const u = anchorUV ? sampled.u * (1 - wLocal) + anchorUV.u * wLocal : sampled.u;
      const v = anchorUV ? sampled.v * (1 - wLocal) + anchorUV.v * wLocal : sampled.v;
      const speedMs = Math.hypot(u, v);

      // 화면 Y축은 아래쪽이 +이므로 북향 벡터 v의 부호를 반전(-v)
      data[outIdx] = u * pxScale;
      data[outIdx + 1] = -v * pxScale;
      data[outIdx + 2] = speedMs;
    }
  }

  return { cols, rows, width, height, validCount, data };
}

/**
 * Open-Meteo 배치 격자 조회가 일시 실패(429/타임아웃 등)할 때
 * 이미 확보된 포인트 풍속·풍향(localAnchor)으로 즉시 렌더링 가능한 균일 바람 격자를 생성합니다.
 */
export function buildUniformWindGridField(
  spec: WindGridSpec,
  anchor: LocalWindAnchor
): WindGridField {
  const HOURS = 25;
  const totalNodes = spec.rows * spec.cols;
  const uv = meteorologicalToUV(anchor.speedMs, anchor.directionDeg);
  const uByHour: Float32Array[] = Array.from({ length: HOURS }, () => {
    const arr = new Float32Array(totalNodes);
    arr.fill(uv.u);
    return arr;
  });
  const vByHour: Float32Array[] = Array.from({ length: HOURS }, () => {
    const arr = new Float32Array(totalNodes);
    arr.fill(uv.v);
    return arr;
  });
  return {
    spec: { ...spec, cacheKey: `${spec.cacheKey}_anchor_fallback` },
    hours: HOURS,
    uByHour,
    vByHour,
    fetchedAt: Date.now(),
  };
}

/** 테스트 격리용 캐시 초기화 */
export function clearWindGridCache(): void {
  memoryWindGridCache.clear();
  inFlightWindGrid.clear();
}
