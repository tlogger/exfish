import { describe, expect, it, beforeEach } from 'vitest';
import {
  COUNTRY_MANIFESTS,
  resolveRegionByCoord,
  resolveSpotGeoContext,
  enforceMapProviderForRegion,
} from './countryManifest';
import {
  APP_CONFIG_STORAGE_KEY,
  loadAppConfig,
  saveAppConfig,
  resetAppConfigCache,
} from './appConfigStore';

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
}

describe('countryManifest & resolveRegionByCoord', () => {
  it('classifies Korean mainland and islands (Busan, Jeju, Ulleungdo, Dokdo) and East Coast gaps as KR', () => {
    expect(resolveRegionByCoord(35.1028, 129.0403)).toBe('KR'); // Busan
    expect(resolveRegionByCoord(33.5141, 126.5297)).toBe('KR'); // Jeju
    expect(resolveRegionByCoord(37.4844, 130.9057)).toBe('KR'); // Ulleungdo
    expect(resolveRegionByCoord(37.2422, 131.8647)).toBe('KR'); // Dokdo
    expect(resolveRegionByCoord(37.066, 129.424)).toBe('KR');   // Uljin Daejin Port (43.3km from Hupo)
    expect(resolveRegionByCoord(37.058, 129.425)).toBe('KR');   // Jukbyeon Port (42.4km from Hupo)
    expect(resolveRegionByCoord(37.898, 128.829)).toBe('KR');   // Jumunjin (East Coast gap)
    expect(resolveRegionByCoord(36.415, 129.403)).toBe('KR');   // Yeongdeok
    expect(resolveRegionByCoord(35.99, 129.555)).toBe('KR');    // Guryongpo
  });

  it('classifies Western Japan (Hakata/Kyushu, Hiroshima, Tsushima) and Tokyo/Otaru as JP, never KR', () => {
    expect(resolveRegionByCoord(33.5902, 130.4017)).toBe('JP'); // Hakata (Q3 port)
    expect(resolveRegionByCoord(34.3853, 132.4553)).toBe('JP'); // Hiroshima
    expect(resolveRegionByCoord(34.6552, 129.4694)).toBe('JP'); // Tsushima Hitakatsu
    expect(resolveRegionByCoord(35.6528, 139.7745)).toBe('JP'); // Tokyo Bay
    expect(resolveRegionByCoord(43.1907, 140.9947)).toBe('JP'); // Otaru
  });

  it('derives SpotGeoContext with KR-only rock evacuation timer and regional providers', () => {
    const krGeo = resolveSpotGeoContext(35.1028, 129.0403);
    expect(krGeo.spotRegion).toBe('KR');
    expect(krGeo.tideProviderKey).toBe('khoa');
    expect(krGeo.depthProviderKey).toBe('khoa_150m');
    expect(krGeo.enableRockEvacTimer).toBe(true);
    expect(krGeo.tideNameScheme).toBe('kr_mul');
    expect(krGeo.navigationApps).toContain('kakao');

    const jpGeo = resolveSpotGeoContext(33.5902, 130.4017);
    expect(jpGeo.spotRegion).toBe('JP');
    expect(jpGeo.tideProviderKey).toBe('jma');
    expect(jpGeo.depthProviderKey).toBe('prior_plus_calib');
    expect(jpGeo.enableRockEvacTimer).toBe(false);
    expect(jpGeo.tideNameScheme).toBe('jp_5stage');
    expect(jpGeo.navigationApps).not.toContain('kakao');
  });

  it('locks overseas regions to osm mapProvider while keeping all 4 providers for KR', () => {
    expect(COUNTRY_MANIFESTS.KR.allowedMapProviders).toEqual(['vworld', 'kakao', 'google', 'osm']);
    expect(COUNTRY_MANIFESTS.JP.allowedMapProviders).toEqual(['osm']);
    expect(enforceMapProviderForRegion('kakao', 'KR')).toBe('kakao');
    expect(enforceMapProviderForRegion('kakao', 'JP')).toBe('osm');
    expect(enforceMapProviderForRegion('vworld', 'JP')).toBe('osm');
  });
});

describe('appConfigStore migration & persistence', () => {
  let memStorage: Storage;

  beforeEach(() => {
    memStorage = createMemoryStorage();
    resetAppConfigCache();
  });

  it('returns fresh non-onboarded Local-Only Basic config when storage is empty', () => {
    const cfg = loadAppConfig(memStorage);
    expect(cfg.onboarded).toBe(false);
    expect(cfg.storageMode).toBe('local_only');
    expect(cfg.uiMode).toBe('basic');
    expect(cfg.startupLocationMode).toBe('last_viewed');
  });

  it('persists startupLocationMode (last_viewed default vs nearest_gps)', () => {
    const initial = loadAppConfig(memStorage);
    expect(initial.startupLocationMode).toBe('last_viewed');

    saveAppConfig({ ...initial, startupLocationMode: 'nearest_gps' }, memStorage);
    resetAppConfigCache();
    expect(loadAppConfig(memStorage).startupLocationMode).toBe('nearest_gps');
  });

  it('migrates legacy KR keys without session token into KR local_only and preserves existing keys', () => {
    memStorage.setItem('exfish_map_provider', 'vworld');
    memStorage.setItem('exfish_favorite_spot_ids', '["spot-1"]');

    const cfg = loadAppConfig(memStorage);
    expect(cfg.onboarded).toBe(true);
    expect(cfg.homeRegion).toBe('KR');
    expect(cfg.uiLocale).toBe('ko');
    expect(cfg.uiMode).toBe('basic');
    expect(cfg.storageMode).toBe('local_only');
    expect(cfg.mapProvider).toBe('vworld');
    // Legacy keys must NOT be deleted
    expect(memStorage.getItem('exfish_map_provider')).toBe('vworld');
    expect(memStorage.getItem(APP_CONFIG_STORAGE_KEY)).not.toBeNull();
  });

  it('preserves cloud_sync for existing KR users who hold exfish_user_session_token', () => {
    memStorage.setItem('exfish_favorite_spot_ids', '["spot-1"]');
    memStorage.setItem('exfish_user_session_token', 'signed-hmac-token');

    const cfg = loadAppConfig(memStorage);
    expect(cfg.onboarded).toBe(true);
    expect(cfg.homeRegion).toBe('KR');
    expect(cfg.storageMode).toBe('cloud_sync');
  });

  it('enforces osm when saving a JP config with a non-osm mapProvider', () => {
    const saved = saveAppConfig(
      {
        onboarded: true,
        homeRegion: 'JP',
        uiLocale: 'ja',
        uiMode: 'expert',
        storageMode: 'local_only',
        mapProvider: 'kakao',
        mapSecondaryLang: 'ja',
      },
      memStorage
    );
    expect(saved.mapProvider).toBe('osm');
    const reloaded = loadAppConfig(memStorage);
    expect(reloaded.homeRegion).toBe('JP');
    expect(reloaded.mapProvider).toBe('osm');
    expect(reloaded.uiMode).toBe('expert');
  });
});
