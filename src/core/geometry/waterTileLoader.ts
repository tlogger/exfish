import { VectorTile } from '@mapbox/vector-tile';
import { PbfReader } from 'pbf';
import {
  computeAutoCastingArc,
  type AutoCastingArcResult,
  type WaterFeatureLike,
} from './waterRaycaster';

const TILEJSON_URL = 'https://tiles.openfreemap.org/planet';
const DEFAULT_ZOOM = 14;
const TEMPLATE_TTL_MS = 6 * 60 * 60 * 1000;
const MAX_CACHED_TILES = 64;

export interface TileCoord {
  z: number;
  x: number;
  y: number;
}

export interface TileGeoBounds {
  swLat: number;
  swLng: number;
  neLat: number;
  neLng: number;
}

let cachedTemplate: { url: string; fetchedAt: number } | null = null;
const waterTileCache = new Map<string, WaterFeatureLike[]>();

/**
 * WGS84 위경도를 Web Mercator Slippy Map 타일 좌표(x, y)로 변환
 */
export function latLngToTileXY(
  lat: number,
  lng: number,
  zoom: number = DEFAULT_ZOOM
): { z: number; x: number; y: number } {
  const n = Math.pow(2, zoom);
  const clampedLat = Math.max(-85.0511, Math.min(85.0511, lat));
  const latRad = (clampedLat * Math.PI) / 180;
  const x = Math.floor(((lng + 180) / 360) * n);
  const y = Math.floor(
    ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n
  );
  return {
    z: zoom,
    x: Math.max(0, Math.min(n - 1, x)),
    y: Math.max(0, Math.min(n - 1, y)),
  };
}

async function getTileUrlTemplate(): Promise<string | null> {
  if (cachedTemplate && Date.now() - cachedTemplate.fetchedAt < TEMPLATE_TTL_MS) {
    return cachedTemplate.url;
  }
  try {
    const res = await fetch(TILEJSON_URL, { signal: AbortSignal.timeout(5000) });
    if (!res.ok) return null;
    const json = await res.json();
    const template = Array.isArray(json?.tiles) ? String(json.tiles[0] || '') : '';
    if (!template || !template.includes('{z}')) return null;
    cachedTemplate = { url: template, fetchedAt: Date.now() };
    return template;
  } catch {
    return null;
  }
}

/**
 * 뷰포트 경계에 걸치는 z 타일 목록을 중심부 우선으로 열거하며 maxTiles 상한을 적용합니다.
 */
export function enumerateTilesForBounds(
  bounds: TileGeoBounds,
  zoom: number = DEFAULT_ZOOM,
  maxTiles: number = 6
): TileCoord[] {
  const swTile = latLngToTileXY(bounds.swLat, bounds.swLng, zoom);
  const neTile = latLngToTileXY(bounds.neLat, bounds.neLng, zoom);
  const minX = Math.min(swTile.x, neTile.x);
  const maxX = Math.max(swTile.x, neTile.x);
  const minY = Math.min(swTile.y, neTile.y);
  const maxY = Math.max(swTile.y, neTile.y);

  const centerLat = (bounds.swLat + bounds.neLat) * 0.5;
  const centerLng = (bounds.swLng + bounds.neLng) * 0.5;
  const centerTile = latLngToTileXY(centerLat, centerLng, zoom);

  const all: TileCoord[] = [];
  for (let x = minX; x <= maxX; x++) {
    for (let y = minY; y <= maxY; y++) {
      all.push({ z: zoom, x, y });
    }
  }
  all.sort((a, b) => {
    const da = (a.x - centerTile.x) ** 2 + (a.y - centerTile.y) ** 2;
    const db = (b.x - centerTile.x) ** 2 + (b.y - centerTile.y) ** 2;
    return da - db;
  });
  return all.slice(0, Math.max(1, maxTiles));
}

async function fetchWaterFeaturesForTile(z: number, x: number, y: number): Promise<WaterFeatureLike[]> {
  if (typeof fetch === 'undefined') return [];
  const cacheKey = `${z}/${x}/${y}`;
  const hit = waterTileCache.get(cacheKey);
  if (hit) return hit;

  const template = await getTileUrlTemplate();
  if (!template) return [];

  const url = template
    .replace('{z}', String(z))
    .replace('{x}', String(x))
    .replace('{y}', String(y));

  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(6000) });
    if (!res.ok) return [];
    const buf = await res.arrayBuffer();
    if (buf.byteLength === 0) return [];

    const tile = new VectorTile(new PbfReader(new Uint8Array(buf)));
    const waterLayer = tile.layers.water;
    if (!waterLayer || waterLayer.length === 0) {
      waterTileCache.set(cacheKey, []);
      return [];
    }

    const features: WaterFeatureLike[] = [];
    for (let i = 0; i < waterLayer.length; i++) {
      const feature = waterLayer.feature(i);
      const geo = feature.toGeoJSON(x, y, z) as any;
      if (
        geo?.geometry &&
        (geo.geometry.type === 'Polygon' || geo.geometry.type === 'MultiPolygon')
      ) {
        features.push({
          properties: geo.properties || {},
          geometry: geo.geometry,
        });
      }
    }

    if (waterTileCache.size >= MAX_CACHED_TILES) {
      const oldestKey = waterTileCache.keys().next().value;
      if (oldestKey !== undefined) waterTileCache.delete(oldestKey);
    }
    waterTileCache.set(cacheKey, features);
    return features;
  } catch {
    return [];
  }
}

/**
 * OpenFreeMap MVT 단일 타일(.pbf)에서 water 레이어 폴리곤만 경량 추출 (지도 엔진 비종속)
 */
export async function fetchWaterFeaturesForPoint(
  lat: number,
  lng: number,
  zoom: number = DEFAULT_ZOOM
): Promise<WaterFeatureLike[]> {
  const { z, x, y } = latLngToTileXY(lat, lng, zoom);
  return fetchWaterFeaturesForTile(z, x, y);
}

/**
 * 뷰포트 다중 타일(최대 maxTiles장)의 water 레이어 피처를 병렬 수집합니다.
 */
export async function fetchWaterFeaturesForBounds(
  bounds: TileGeoBounds,
  zoom: number = DEFAULT_ZOOM,
  maxTiles: number = 6
): Promise<WaterFeatureLike[]> {
  const tiles = enumerateTilesForBounds(bounds, zoom, maxTiles);
  const results = await Promise.all(tiles.map((t) => fetchWaterFeaturesForTile(t.z, t.x, t.y)));
  return results.flat();
}

/**
 * 지도 엔진(Kakao/VWorld/Google/OSM)과 무관하게 단일 OpenFreeMap 벡터 타일로
 * 24방위 수역 레이캐스트를 수행하여 바다 방향 캐스팅 아크를 자동 산출합니다.
 */
export async function resolveSeawardCastingArc(
  lat: number,
  lng: number,
  options?: {
    windDirDeg?: number;
    seedArc?: { startDeg: number; endDeg: number };
    zoom?: number;
  }
): Promise<AutoCastingArcResult> {
  const zoom = options?.zoom ?? DEFAULT_ZOOM;
  const features = await fetchWaterFeaturesForPoint(lat, lng, zoom);
  const pseudoMap =
    features.length > 0
      ? {
          getZoom: () => zoom,
          querySourceFeatures: () => features,
        }
      : null;

  return computeAutoCastingArc(pseudoMap, lat, lng, {
    windDirDeg: options?.windDirDeg,
    seedArc: options?.seedArc,
    zoom,
    isRasterFallback: features.length === 0,
  });
}

export function clearWaterTileCache(): void {
  cachedTemplate = null;
  waterTileCache.clear();
}
