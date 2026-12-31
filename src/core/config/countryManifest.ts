import type { CurrentUnit, MapProvider, MapSecondaryLang, WindUnit } from '../../types';
import { isOverseasCoordinate } from '../../utils/tideService';

export type RegionCode = 'KR' | 'JP';
export type UiLocale = 'ko' | 'ja' | 'en';
export type UiMode = 'basic' | 'expert';
export type StorageMode = 'local_only' | 'cloud_sync';
export type StartupLocationMode = 'last_viewed' | 'nearest_gps';
export type RigId = 'jighead_worm' | 'metal_jig' | 'hardbait' | 'iso_float' | 'bombarda' | 'egi' | 'surf';
export type SurfProfileId = 'kr_default' | 'jp_nage';
export type TideProviderKey = 'khoa' | 'jma';
export type DepthProviderKey = 'khoa_150m' | 'prior_plus_calib';
export type TideNameScheme = 'kr_mul' | 'jp_5stage';
export type NavigationApp = 'kakao' | 'tmap' | 'naver' | 'google' | 'apple';
export type AuthMode = 'kr_social' | 'hidden_local_only';

export type WeightUnit = 'g' | 'oz' | 'gou';
export type DepthUnit = 'm' | 'ft';
export type TempUnit = 'C' | 'F';
export type DirectionConvention = 'from' | 'to';

export type MapHudButtonId =
  | 'coastalHeatmap'
  | 'windFlow'
  | 'distanceMeasure'
  | 'prohibitedZones'
  | 'haeroadEnc'
  | 'othersPrivateSpots';

export type HeatmapReachOption = 50 | 100 | 150 | 200 | 300 | 'tackle_cast';
export type MlDisplayMode = 'shadow' | 'ml_primary' | 'off';

export interface MapHudConfig {
  visibleButtons: Record<MapHudButtonId, boolean>;
  heatmapReachM: HeatmapReachOption;
  mlDisplayMode: MlDisplayMode;
}

export const DEFAULT_MAP_HUD_CONFIG: MapHudConfig = {
  visibleButtons: {
    coastalHeatmap: true,
    windFlow: true,
    distanceMeasure: true,
    prohibitedZones: true,
    haeroadEnc: true,
    othersPrivateSpots: true,
  },
  heatmapReachM: 200,
  mlDisplayMode: 'shadow',
};

export interface UnitPreset {
  windUnit: WindUnit;
  currentUnit: CurrentUnit;
  weightUnit: WeightUnit;
  depthUnit: DepthUnit;
  tempUnit: TempUnit;
  /** 풍향 표기/입력 관행: 'from'=바람이 불어오는 방향(한국/일본 기상청 표준), 'to'=바람이 불어가는 방향 */
  windDirectionConvention: DirectionConvention;
  /** 조류 방향 표기/입력 관행: 'to'=물이 흘러가는 방향(해양학/KHOA/JMA 표준), 'from'=물이 오는 방향 */
  currentDirectionConvention: DirectionConvention;
}

export const DEFAULT_LOCALE_BY_REGION: Record<RegionCode, UiLocale> = {
  KR: 'ko',
  JP: 'ja',
};

export const DEFAULT_FAVORITE_SPECIES_BY_REGION: Record<RegionCode, string[]> = {
  KR: ['우럭', '광어'],
  JP: ['マアジ', 'アオリイカ'],
};

export interface AppConfigV2 {
  onboarded: boolean;
  uiLocale: UiLocale;
  uiMode: UiMode;
  storageMode: StorageMode;
  /** 앱/웹 시작 시 이동 위치: 'last_viewed'=이전 위치(기본), 'nearest_gps'=GPS 가까운 포인트 */
  startupLocationMode?: StartupLocationMode;
  unitOverrides?: Partial<UnitPreset>;
  mapProvider: MapProvider;
  mapSecondaryLang: MapSecondaryLang;
  homeRegion: RegionCode;
  /** 국가별 관심 대상어종 (국가 전환 시 해당 국가 선택 목록 자동 복원) */
  favoriteSpeciesByRegion?: Partial<Record<RegionCode, string[]>>;
  /** 지도 HUD 버튼 표시 · 해안선 히트맵 도달 범위 · ML Shadow 표시 설정 */
  mapHudConfig?: MapHudConfig;
}

export interface SpotGeoContext {
  spotRegion: RegionCode;
  tideProviderKey: TideProviderKey;
  depthProviderKey: DepthProviderKey;
  enableRockEvacTimer: boolean;
  tideNameScheme: TideNameScheme;
  navigationApps: NavigationApp[];
}

export interface CountryManifest {
  code: RegionCode;
  allowedMapProviders: MapProvider[];
  defaultViewport: { lat: number; lng: number; zoom: number };
  unitPreset: UnitPreset;
  visibleRigIds: RigId[];
  defaultSurfProfileId: SurfProfileId;
  authMode: AuthMode;
}

export const COUNTRY_MANIFESTS: Record<RegionCode, CountryManifest> = {
  KR: {
    code: 'KR',
    allowedMapProviders: ['vworld', 'kakao', 'google', 'osm'],
    defaultViewport: { lat: 35.1028, lng: 129.0403, zoom: 11 },
    unitPreset: {
      windUnit: 'ms',
      currentUnit: 'ms',
      weightUnit: 'g',
      depthUnit: 'm',
      tempUnit: 'C',
      windDirectionConvention: 'from',
      currentDirectionConvention: 'to',
    },
    visibleRigIds: ['jighead_worm', 'metal_jig', 'hardbait', 'iso_float', 'bombarda', 'egi', 'surf'],
    defaultSurfProfileId: 'kr_default',
    authMode: 'kr_social',
  },
  JP: {
    code: 'JP',
    allowedMapProviders: ['osm'],
    defaultViewport: { lat: 35.6528, lng: 139.7745, zoom: 11 },
    unitPreset: {
      windUnit: 'ms',
      currentUnit: 'knot',
      weightUnit: 'g',
      depthUnit: 'm',
      tempUnit: 'C',
      windDirectionConvention: 'from',
      currentDirectionConvention: 'to',
    },
    visibleRigIds: ['jighead_worm', 'metal_jig', 'hardbait', 'iso_float', 'bombarda', 'egi', 'surf'],
    defaultSurfProfileId: 'jp_nage',
    authMode: 'hidden_local_only',
  },
};

/**
 * 좌표 기반 물리/지역 권역 판별
 * - 거친 사각형 `isKoreaBounds` 대신 `tideService.ts`의 `isOverseasCoordinate`(KHOA 52개 관측소 35km 컷오프)를 재사용해
 *   서일본(규슈·하카타·히로시마·대마도)이 `'KR'`로 오분류되는 결함을 방지합니다.
 */
export function resolveRegionByCoord(lat: number, lng: number): RegionCode {
  return isOverseasCoordinate(lat, lng) ? 'JP' : 'KR';
}

export function resolveSpotGeoContext(lat: number, lng: number): SpotGeoContext {
  const spotRegion = resolveRegionByCoord(lat, lng);
  if (spotRegion === 'KR') {
    return {
      spotRegion: 'KR',
      tideProviderKey: 'khoa',
      depthProviderKey: 'khoa_150m',
      enableRockEvacTimer: true,
      tideNameScheme: 'kr_mul',
      navigationApps: ['kakao', 'tmap', 'naver', 'google'],
    };
  }
  return {
    spotRegion: 'JP',
    tideProviderKey: 'jma',
    depthProviderKey: 'prior_plus_calib',
    enableRockEvacTimer: false,
    tideNameScheme: 'jp_5stage',
    navigationApps: ['google', 'apple'],
  };
}

export function enforceMapProviderForRegion(provider: MapProvider, region: RegionCode): MapProvider {
  const allowed: MapProvider[] = COUNTRY_MANIFESTS[region]?.allowedMapProviders ?? ['osm'];
  return allowed.includes(provider) ? provider : allowed[0];
}
