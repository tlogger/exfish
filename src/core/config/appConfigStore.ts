import type { MapProvider, MapSecondaryLang } from '../../types';
import {
  type AppConfigV2,
  DEFAULT_FAVORITE_SPECIES_BY_REGION,
  DEFAULT_MAP_HUD_CONFIG,
  type HeatmapReachOption,
  type MapHudConfig,
  type MlDisplayMode,
  type RegionCode,
  enforceMapProviderForRegion,
} from './countryManifest';

export const APP_CONFIG_STORAGE_KEY = 'exfish_app_config_v2';

const VALID_REACH_VALUES = new Set<HeatmapReachOption>([50, 100, 150, 200, 300, 'tackle_cast']);
const VALID_ML_MODES = new Set<MlDisplayMode>(['shadow', 'ml_primary', 'off']);

export function normalizeMapHudConfig(raw?: Partial<MapHudConfig>): MapHudConfig {
  const rb = raw?.visibleButtons;
  const reach = raw?.heatmapReachM;
  const mode = raw?.mlDisplayMode;

  return {
    visibleButtons: {
      coastalHeatmap: rb?.coastalHeatmap ?? DEFAULT_MAP_HUD_CONFIG.visibleButtons.coastalHeatmap,
      windFlow: rb?.windFlow ?? DEFAULT_MAP_HUD_CONFIG.visibleButtons.windFlow,
      distanceMeasure: rb?.distanceMeasure ?? DEFAULT_MAP_HUD_CONFIG.visibleButtons.distanceMeasure,
      prohibitedZones: rb?.prohibitedZones ?? DEFAULT_MAP_HUD_CONFIG.visibleButtons.prohibitedZones,
      haeroadEnc: rb?.haeroadEnc ?? DEFAULT_MAP_HUD_CONFIG.visibleButtons.haeroadEnc,
      othersPrivateSpots: rb?.othersPrivateSpots ?? DEFAULT_MAP_HUD_CONFIG.visibleButtons.othersPrivateSpots,
    },
    heatmapReachM: reach !== undefined && VALID_REACH_VALUES.has(reach) ? reach : DEFAULT_MAP_HUD_CONFIG.heatmapReachM,
    mlDisplayMode: mode !== undefined && VALID_ML_MODES.has(mode) ? mode : DEFAULT_MAP_HUD_CONFIG.mlDisplayMode,
  };
}

export function resolveHeatmapReachMeters(
  option: HeatmapReachOption | undefined,
  tackleCastMeters?: number
): number {
  const resolved = option ?? DEFAULT_MAP_HUD_CONFIG.heatmapReachM;
  if (resolved === 'tackle_cast') {
    if (typeof tackleCastMeters === 'number' && Number.isFinite(tackleCastMeters) && tackleCastMeters > 0) {
      return Math.max(50, Math.min(300, Math.round(tackleCastMeters)));
    }
    return 200;
  }
  return resolved;
}

const LEGACY_KR_KEYS = [
  'exfish_map_provider',
  'exfish_map_mode',
  'exfish_map_secondary_lang',
  'exfish_wind_unit',
  'exfish_sun_mode',
  'exfish_favorite_spot_ids',
  'exfish_tackle_presets_v1',
  'exfish_compare_spot_ids_v1',
  'exfish_rig_weight_g',
] as const;

const SESSION_TOKEN_KEY = 'exfish_user_session_token';

let cachedConfig: AppConfigV2 | null = null;

function getDefaultStorage(): Storage | null {
  if (typeof window !== 'undefined' && typeof window.localStorage !== 'undefined') {
    return window.localStorage;
  }
  if (typeof localStorage !== 'undefined') {
    return localStorage;
  }
  return null;
}

function detectLegacyKrKeys(storage: Storage): boolean {
  for (const key of LEGACY_KR_KEYS) {
    if (storage.getItem(key) !== null) return true;
  }
  for (let i = 0; i < storage.length; i++) {
    const k = storage.key(i);
    if (k && k.startsWith('exfish_tackle_')) return true;
  }
  return false;
}

function parseMapProvider(raw: string | null): MapProvider {
  if (raw === 'vworld' || raw === 'kakao' || raw === 'google' || raw === 'osm') {
    return raw;
  }
  return 'kakao';
}

function parseSecondaryLang(raw: string | null): MapSecondaryLang {
  if (raw === 'ko' || raw === 'en' || raw === 'ja') return raw;
  return 'ko';
}

export function getActiveFavoriteSpecies(config: AppConfigV2): string[] {
  const saved = config.favoriteSpeciesByRegion?.[config.homeRegion];
  if (Array.isArray(saved) && saved.length > 0) return saved;
  return DEFAULT_FAVORITE_SPECIES_BY_REGION[config.homeRegion] ?? DEFAULT_FAVORITE_SPECIES_BY_REGION.KR;
}

export function createDefaultAppConfig(homeRegion: RegionCode = 'KR'): AppConfigV2 {
  const isJp = homeRegion === 'JP';
  return {
    onboarded: false,
    uiLocale: isJp ? 'ja' : 'ko',
    uiMode: 'basic',
    storageMode: 'local_only',
    startupLocationMode: 'last_viewed',
    mapProvider: enforceMapProviderForRegion(isJp ? 'osm' : 'kakao', homeRegion),
    mapSecondaryLang: isJp ? 'ja' : 'ko',
    homeRegion,
    favoriteSpeciesByRegion: {
      KR: [...DEFAULT_FAVORITE_SPECIES_BY_REGION.KR],
      JP: [...DEFAULT_FAVORITE_SPECIES_BY_REGION.JP],
    },
    mapHudConfig: normalizeMapHudConfig(),
  };
}

export function loadAppConfig(storageArg?: Storage | null): AppConfigV2 {
  const storage = storageArg !== undefined ? storageArg : getDefaultStorage();
  if (!storage) {
    return createDefaultAppConfig('KR');
  }

  try {
    const raw = storage.getItem(APP_CONFIG_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<AppConfigV2>;
      const homeRegion: RegionCode = parsed.homeRegion === 'JP' ? 'JP' : 'KR';
      const normalized: AppConfigV2 = {
        onboarded: Boolean(parsed.onboarded),
        uiLocale: parsed.uiLocale === 'ja' || parsed.uiLocale === 'en' ? parsed.uiLocale : 'ko',
        uiMode: parsed.uiMode === 'expert' ? 'expert' : 'basic',
        storageMode: parsed.storageMode === 'cloud_sync' ? 'cloud_sync' : 'local_only',
        startupLocationMode: parsed.startupLocationMode === 'nearest_gps' ? 'nearest_gps' : 'last_viewed',
        unitOverrides: parsed.unitOverrides,
        mapProvider: enforceMapProviderForRegion(parsed.mapProvider ?? (homeRegion === 'JP' ? 'osm' : 'kakao'), homeRegion),
        mapSecondaryLang: parseSecondaryLang(parsed.mapSecondaryLang ?? (homeRegion === 'JP' ? 'ja' : 'ko')),
        homeRegion,
        favoriteSpeciesByRegion: parsed.favoriteSpeciesByRegion ?? {
          KR: [...DEFAULT_FAVORITE_SPECIES_BY_REGION.KR],
          JP: [...DEFAULT_FAVORITE_SPECIES_BY_REGION.JP],
        },
        mapHudConfig: normalizeMapHudConfig(parsed.mapHudConfig),
      };
      cachedConfig = normalized;
      return normalized;
    }

    // 기존 국내 localStorage 키 감지 시 기존 키를 삭제하지 않는 1회성 마이그레이션 수행
    if (detectLegacyKrKeys(storage)) {
      const hasSessionToken = Boolean(storage.getItem(SESSION_TOKEN_KEY));
      const migrated: AppConfigV2 = {
        onboarded: true,
        homeRegion: 'KR',
        uiLocale: 'ko',
        uiMode: 'basic',
        storageMode: hasSessionToken ? 'cloud_sync' : 'local_only',
        startupLocationMode: 'last_viewed',
        mapProvider: parseMapProvider(storage.getItem('exfish_map_provider')),
        mapSecondaryLang: parseSecondaryLang(storage.getItem('exfish_map_secondary_lang')),
        mapHudConfig: normalizeMapHudConfig(),
      };
      storage.setItem(APP_CONFIG_STORAGE_KEY, JSON.stringify(migrated));
      cachedConfig = migrated;
      return migrated;
    }
  } catch {
    // 손상된 JSON 시 기본값 폴백
  }

  const fresh = createDefaultAppConfig('KR');
  cachedConfig = fresh;
  return fresh;
}

export function saveAppConfig(next: AppConfigV2, storageArg?: Storage | null): AppConfigV2 {
  const normalized: AppConfigV2 = {
    ...next,
    mapProvider: enforceMapProviderForRegion(next.mapProvider, next.homeRegion),
    mapHudConfig: normalizeMapHudConfig(next.mapHudConfig),
  };
  const storage = storageArg !== undefined ? storageArg : getDefaultStorage();
  if (storage) {
    try {
      storage.setItem(APP_CONFIG_STORAGE_KEY, JSON.stringify(normalized));
    } catch {
      // ignore quota error
    }
  }
  cachedConfig = normalized;
  return normalized;
}

export function getCachedAppConfig(): AppConfigV2 {
  return cachedConfig ?? loadAppConfig();
}

export function resetAppConfigCache(): void {
  cachedConfig = null;
}
